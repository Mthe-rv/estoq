import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./supabaseConfig.js";
import { appResetPasswordUrl, appRouteUrl } from "./runtimeConfig.js";
import { clearSensitiveState, createId, loadState, updateState } from "./store.js";
import { savedThemePreference } from "./utils.js";

const configuredUrl = SUPABASE_URL && !SUPABASE_URL.includes("YOUR-PROJECT-REF");
const configuredKey = SUPABASE_PUBLISHABLE_KEY && !SUPABASE_PUBLISHABLE_KEY.includes("YOUR_PUBLIC_KEY");

export const isSupabaseConfigured = Boolean(configuredUrl && configuredKey);

export let supabase = null;

let supabaseClientPromise = null;
let supabaseClientError = null;
const syncPromises = new Map();

export async function ensureSupabaseClient() {
  if (!isSupabaseConfigured) return null;
  if (supabase) return supabase;
  if (supabaseClientPromise) return supabaseClientPromise;

  supabaseClientPromise = import("../vendor/supabase-js.mjs")
    .then(({ createClient }) => {
      supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        auth: {
          autoRefreshToken: true,
          detectSessionInUrl: true,
          persistSession: true,
        },
      });
      return supabase;
    })
    .catch((error) => {
      supabaseClientError = error;
      console.warn("Não foi possível carregar o Supabase.", error);
      supabaseClientPromise = null;
      return null;
    });

  return supabaseClientPromise;
}

function supabaseUnavailableMessage() {
  return supabaseClientError
    ? "Não foi possível carregar o Supabase. Verifique a internet e tente novamente."
    : "Configure o Supabase antes de continuar.";
}

async function waitForSupabaseClient(timeoutMs = 2500) {
  return Promise.race([
    ensureSupabaseClient(),
    new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs)),
  ]);
}

function withTimeout(promise, timeoutMs, fallbackValue = null) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(fallbackValue), timeoutMs)),
  ]);
}

const ACTIVE_COMPANY_KEY = "controle_facil_active_company";
const PENDING_OWNER_REGISTRATION_KEY = "estoq_pending_owner_registration";
const INTERNAL_EMPLOYEE_DOMAIN = "users.estoqq.com.br";

function cleanInternalLogin(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9._-]+/g, "");
}

function internalEmployeeEmail(companyCode, username) {
  return `${cleanInternalLogin(companyCode)}.${cleanInternalLogin(username)}@${INTERNAL_EMPLOYEE_DOMAIN}`;
}

function authRedirectUrl(plan = "") {
  const selectedPlan = String(plan || "").trim();
  return selectedPlan ? appRouteUrl(`subscription?checkout=${selectedPlan}`) : appRouteUrl("dashboard");
}

function passwordResetRedirectUrl() {
  return appResetPasswordUrl();
}

function savePendingOwnerRegistration(payload = {}) {
  const email = String(payload.email || "").trim().toLowerCase();
  const company = String(payload.company || "").trim();
  if (!email || !company) return;

  sessionStorage.setItem(
    PENDING_OWNER_REGISTRATION_KEY,
    JSON.stringify({
      email,
      name: String(payload.name || "").trim(),
      company,
      companyDocumentType: payload.companyDocumentType || "",
      companyDocument: String(payload.companyDocument || "").trim(),
      plan: payload.plan || "professional",
      savedAt: Date.now(),
    })
  );
}

function loadPendingOwnerRegistration(email) {
  try {
    const pending = JSON.parse(sessionStorage.getItem(PENDING_OWNER_REGISTRATION_KEY) || "null");
    if (!pending?.email || pending.email !== String(email || "").trim().toLowerCase()) return null;

    const maxAgeMs = 1000 * 60 * 60 * 24;
    if (Date.now() - Number(pending.savedAt || 0) > maxAgeMs) {
      sessionStorage.removeItem(PENDING_OWNER_REGISTRATION_KEY);
      return null;
    }

    return pending;
  } catch {
    sessionStorage.removeItem(PENDING_OWNER_REGISTRATION_KEY);
    return null;
  }
}

function clearPendingOwnerRegistration() {
  sessionStorage.removeItem(PENDING_OWNER_REGISTRATION_KEY);
}

function metadataProfile(authUser, fallback = {}) {
  const metadata = authUser?.user_metadata || {};
  return {
    name: fallback.name || metadata.name || authUser?.email?.split("@")[0] || "Usuário",
    company: fallback.company || metadata.company || "Minha empresa",
    companyDocumentType: fallback.companyDocumentType || metadata.companyDocumentType || "",
    companyDocument: fallback.companyDocument || metadata.companyDocument || "",
    plan: fallback.plan || metadata.plan || "professional",
  };
}

async function fetchMemberships(authUser) {
  const { data, error } = await supabase
    .from("company_users")
    .select(
      `
        id,
        company_id,
        name,
        email,
        username,
        login_type,
        role,
        active,
        company:company_id (
          id,
          name,
          owner_name,
          plan,
          subscription_status,
          currency,
          pix_key,
          low_stock_default,
          theme,
          trial_ends_at,
          demo_access,
          created_at,
          company_code,
          payment_provider,
          wiven_offer_code,
          wiven_subscription_id,
          wiven_subscription_status,
          wiven_checkout_session_id,
          wiven_transaction_id,
          wiven_subscription_started_at,
          document_type,
          document
        )
      `
    )
    .eq("user_id", authUser.id)
    .eq("active", true)
    .order("created_at", { ascending: false });

  if (error) {
    console.warn("Não foi possível buscar empresa do usuário.", error);
    return [];
  }

  return data || [];
}

function chooseMembership(memberships) {
  if (!memberships.length) return null;

  const stateCompanyId = loadState().settings.companyId;
  const savedCompanyId = localStorage.getItem(ACTIVE_COMPANY_KEY);
  const preferredCompanyId = savedCompanyId || stateCompanyId;
  const preferredMembership = memberships.find((item) => item.company_id === preferredCompanyId);
  if (preferredMembership) return preferredMembership;

  const subscribedOwnerMembership = memberships.find((item) => {
    const company = Array.isArray(item.company) ? item.company[0] : item.company;
    return item.role === "owner" && company?.wiven_subscription_id;
  });

  return subscribedOwnerMembership || memberships[0];
}

async function createCompanyIfNeeded(authUser, fallback = {}) {
  const profile = metadataProfile(authUser, fallback);

  if (!profile.company || profile.company === "Minha empresa") {
    return null;
  }

  const existingMemberships = await fetchMemberships(authUser);
  const existingMembership = chooseMembership(existingMemberships);
  if (existingMembership) return existingMembership;

  const { error } = await supabase.rpc("create_company_for_current_user", {
    company_name: profile.company,
    owner_name: profile.name,
    owner_email: authUser.email,
    selected_plan: profile.plan,
    company_document_type: profile.companyDocumentType || null,
    company_document: profile.companyDocument || null,
  });

  if (error) {
    console.warn("Não foi possível criar empresa no Supabase.", error);
    return null;
  }

  const memberships = await fetchMemberships(authUser);
  return chooseMembership(memberships);
}

async function claimPendingMembership() {
  const { error } = await supabase.rpc("claim_pending_company_membership");
  if (error) {
    console.warn("Não foi possível vincular funcionário pendente.", error);
    return false;
  }

  return true;
}

async function claimPendingPaidSubscription(fallback = {}) {
  const profile = metadataProfile(null, fallback);
  const { error } = await supabase.rpc("claim_pending_paid_subscription", {
    company_name: profile.company && profile.company !== "Minha empresa" ? profile.company : null,
    owner_name: profile.name || null,
    selected_plan: profile.plan || "professional",
  });

  if (error) {
    console.warn("Não foi possível recuperar assinatura paga pendente.", error);
    return false;
  }

  return true;
}

function clearCompanyScopedData(draft) {
  draft.products = [];
  draft.customers = [];
  draft.sales = [];
  draft.stockMovements = [];
  draft.cashMovements = [];
  draft.suppliers = [];
  draft.purchases = [];
  draft.accountsReceivable = [];
  draft.cashClosings = [];
  draft.fiscalInvoices = [];
  draft.auditLogs = [];
  draft.reportSnapshot = null;
}

function toCompanyOption(membership) {
  const company = membership.company || {};
  return {
    id: membership.company_id || company.id,
    name: company.name || "Empresa",
    ownerName: company.owner_name || "",
    plan: company.plan || "professional",
    subscriptionStatus: company.subscription_status || "trial",
    trialEndsAt: company.trial_ends_at || "",
    demoAccess: Boolean(company.demo_access),
    paymentProvider: company.payment_provider || "",
    wivenOfferCode: company.wiven_offer_code || "",
    wivenSubscriptionId: company.wiven_subscription_id || "",
    wivenSubscriptionStatus: company.wiven_subscription_status || "",
    wivenCheckoutSessionId: company.wiven_checkout_session_id || "",
    wivenTransactionId: company.wiven_transaction_id || "",
    wivenSubscriptionStartedAt: company.wiven_subscription_started_at || "",
    documentType: company.document_type || "",
    document: company.document || "",
    companyCode: company.company_code || "",
    companyCreatedAt: company.created_at || new Date().toISOString(),
    role: membership.role || "cashier",
  };
}

function syncLocalState(authUser, membership, memberships = [], fallback = {}) {
  if (!authUser) return null;

  const profile = metadataProfile(authUser, fallback);
  const company = membership?.company || {};
  const companyId = membership?.company_id || company.id || createId("cmp");
  const preferredTheme = savedThemePreference();
  let syncedUser = null;
  const companyOptions = memberships.length ? memberships.map(toCompanyOption) : [toCompanyOption(membership)];

  updateState((draft) => {
    const previousCompanyId = draft.settings.companyId;
    const companyChanged = previousCompanyId && previousCompanyId !== companyId;
    const bySupabaseId = draft.users.find((user) => user.supabaseId === authUser.id);
    const byEmail = draft.users.find((user) => user.email?.toLowerCase() === authUser.email?.toLowerCase());
    const user = bySupabaseId || byEmail;

    const payload = {
      supabaseId: authUser.id,
      name: membership?.name || profile.name,
      email: membership?.email || authUser.email,
      username: membership?.username || authUser.user_metadata?.username || "",
      loginType: membership?.login_type || authUser.user_metadata?.loginType || "email",
      companyId,
      company: company.name || profile.company,
      role: membership?.role || "owner",
      active: membership?.active !== false,
    };

    if (user) {
      Object.assign(user, payload);
      delete user.password;
      draft.session = user.id;
      syncedUser = user;
    } else {
      syncedUser = {
        id: createId("usr"),
        ...payload,
      };
      draft.users.push(syncedUser);
      draft.session = syncedUser.id;
    }

    draft.companies = companyOptions;
    draft.settings.companyId = companyId;
    draft.settings.companyName = company.name || profile.company;
    draft.settings.ownerName = company.owner_name || profile.name;
    draft.settings.plan = company.plan || draft.settings.plan || "professional";
    draft.settings.subscriptionStatus = company.subscription_status || draft.settings.subscriptionStatus || "trial";
    draft.settings.trialEndsAt = company.trial_ends_at || draft.settings.trialEndsAt || "";
    draft.settings.demoAccess = Boolean(company.demo_access);
    draft.settings.paymentProvider = company.payment_provider || "";
    draft.settings.wivenOfferCode = company.wiven_offer_code || "";
    draft.settings.wivenSubscriptionId = company.wiven_subscription_id || "";
    draft.settings.wivenSubscriptionStatus = company.wiven_subscription_status || "";
    draft.settings.wivenCheckoutSessionId = company.wiven_checkout_session_id || "";
    draft.settings.wivenTransactionId = company.wiven_transaction_id || "";
    draft.settings.wivenSubscriptionStartedAt = company.wiven_subscription_started_at || "";
    draft.settings.companyDocumentType = company.document_type || profile.companyDocumentType || "";
    draft.settings.companyDocument = company.document || profile.companyDocument || "";
    draft.settings.companyCode = company.company_code || draft.settings.companyCode || "";
    draft.settings.companyCreatedAt = company.created_at || draft.settings.companyCreatedAt || new Date().toISOString();
    draft.settings.currency = company.currency || draft.settings.currency || "BRL";
    draft.settings.pixKey = company.pix_key || draft.settings.pixKey || "";
    draft.settings.theme = preferredTheme || company.theme || draft.settings.theme || "light";
    draft.settings.lowStockDefault = Number(company.low_stock_default || draft.settings.lowStockDefault || 8);

    if (companyChanged) {
      clearCompanyScopedData(draft);
    }
  });

  localStorage.setItem(ACTIVE_COMPANY_KEY, companyId);
  return syncedUser;
}

async function syncAuthenticatedUser(authUser, fallback = {}) {
  if (!authUser) return null;

  const key = authUser.id;
  if (syncPromises.has(key)) return syncPromises.get(key);

  const syncPromise = (async () => {
    await claimPendingMembership();
    let memberships = await fetchMemberships(authUser);
    let membership = chooseMembership(memberships);

    if (!membership) {
      membership = await createCompanyIfNeeded(authUser, fallback);
      memberships = membership ? await fetchMemberships(authUser) : [];
    }

    if (!membership) {
      const claimedPaidSubscription = await claimPendingPaidSubscription(fallback);
      if (claimedPaidSubscription) {
        memberships = await fetchMemberships(authUser);
        membership = chooseMembership(memberships);
      }
    }

    if (!membership) return null;

    return syncLocalState(authUser, membership, memberships, fallback);
  })().finally(() => {
    syncPromises.delete(key);
  });

  syncPromises.set(key, syncPromise);
  return syncPromise;
}

function currentLocalUserFor(authUser) {
  const state = loadState();
  return (
    state.users.find(
      (user) =>
        user.supabaseId === authUser?.id &&
        user.id === state.session &&
        user.companyId === state.settings.companyId &&
        user.active !== false
    ) ||
    null
  );
}

function clearLocalSession() {
  if (!loadState().session) return;

  updateState((draft) => {
    draft.session = null;
  });
}

function clearBrowserPrivateData() {
  localStorage.removeItem(ACTIVE_COMPANY_KEY);
  sessionStorage.removeItem(PENDING_OWNER_REGISTRATION_KEY);
  clearSensitiveState();
}

export async function currentUser() {
  await waitForSupabaseClient();
  if (!supabase) return null;

  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error || !session?.user) {
    clearBrowserPrivateData();
    return null;
  }

  const localUser = currentLocalUserFor(session.user);
  if (localUser && loadState().companies?.length) return localUser;

  return syncAuthenticatedUser(session.user);
}

export async function login(email, password) {
  await waitForSupabaseClient(5000);
  if (!supabase) {
    return { ok: false, message: supabaseUnavailableMessage() };
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    return { ok: false, message: "E-mail ou senha inválidos." };
  }

  const syncedUser = await withTimeout(syncAuthenticatedUser(data.user || data.session?.user), 10000, null);
  if (!syncedUser) {
    await supabase.auth.signOut();
    clearBrowserPrivateData();
    return {
      ok: false,
      message: "Este e-mail ainda não está vinculado a nenhuma empresa. Peça ao proprietário para cadastrar você como funcionário.",
    };
  }

  return { ok: true };
}

export async function loginInternalEmployee(companyCode, username, password) {
  const cleanCompanyCode = cleanInternalLogin(companyCode);
  const cleanUsername = cleanInternalLogin(username);
  if (!cleanCompanyCode || !cleanUsername) {
    return { ok: false, message: "Informe o código da empresa e o usuário." };
  }

  return login(internalEmployeeEmail(cleanCompanyCode, cleanUsername), password);
}

export async function register(payload) {
  await ensureSupabaseClient();
  if (!supabase) {
    return { ok: false, message: supabaseUnavailableMessage() };
  }

  const company = payload.company?.trim() || "";
  const companyDocument = company ? payload.companyDocument?.trim() || "" : "";
  const companyDocumentType = companyDocument ? payload.companyDocumentType || "cnpj" : "";
  const selectedPlan = payload.plan || "";

  if (company && !selectedPlan) {
    return { ok: false, message: "Escolha um plano antes de criar a conta da empresa." };
  }

  const { data, error } = await supabase.auth.signUp({
    email: payload.email,
    password: payload.password,
    options: {
      data: {
        name: payload.name,
        company,
        companyDocumentType,
        companyDocument,
        plan: selectedPlan || "professional",
      },
      emailRedirectTo: authRedirectUrl(selectedPlan),
    },
  });

  if (error) {
    const alreadyRegistered = /already registered|already exists|user.*registered/i.test(error.message || "");
    if (alreadyRegistered) {
      savePendingOwnerRegistration({
        email: payload.email,
        name: payload.name,
        company,
        companyDocumentType,
        companyDocument,
        plan: selectedPlan || "professional",
      });

      const { data: loginData, error: loginError } = await supabase.auth.signInWithPassword({
        email: payload.email,
        password: payload.password,
      });

      if (!loginError && (loginData.user || loginData.session?.user)) {
        const authUser = loginData.user || loginData.session.user;
        await syncAuthenticatedUser(authUser, {
          name: payload.name,
          company,
          companyDocumentType,
          companyDocument,
          plan: selectedPlan || "professional",
        });

        const linkedUser = currentLocalUserFor(authUser);
        if (linkedUser) {
          clearPendingOwnerRegistration();
          return { ok: true };
        }
      }

      await supabase.auth.resetPasswordForEmail(payload.email, {
        redirectTo: passwordResetRedirectUrl(),
      });

      return {
        ok: false,
        message:
          "Este e-mail já tem uma conta. Se foi você quem comprou o plano, entre com a mesma senha ou use 'Esqueci minha senha'.",
      };
    }

    return { ok: false, message: error.message || "Não foi possível criar a conta." };
  }

  if (!data.session) {
    return {
      ok: true,
      needsConfirmation: true,
      message: selectedPlan
        ? "Conta criada. Confira seu e-mail para confirmar o acesso. Depois da confirmação, vamos abrir a assinatura escolhida."
        : "Conta criada. Confira seu e-mail para confirmar o acesso.",
    };
  }

  await syncAuthenticatedUser(data.user, {
    name: payload.name,
    company,
    companyDocumentType,
    companyDocument,
    plan: selectedPlan || "professional",
  });

  const linkedUser = currentLocalUserFor(data.user);
  if (!linkedUser) {
    await supabase.auth.signOut();
    clearBrowserPrivateData();
    return {
      ok: false,
      message: company
        ? "Não foi possível criar sua empresa. Se você ? funcionário, use o e-mail cadastrado pelo proprietário e deixe Empresa em branco."
        : "Seu e-mail ainda não foi cadastrado por um proprietário. Se você é dono, informe o nome da empresa.",
    };
  }

  return { ok: true };
}

export async function requestPasswordReset(email) {
  await ensureSupabaseClient();
  if (!supabase) {
    return { ok: false, message: supabaseUnavailableMessage() };
  }

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: passwordResetRedirectUrl(),
  });

  if (error) {
    return { ok: false, message: error.message || "Não foi possível enviar o e-mail de recuperação." };
  }

  return {
    ok: true,
    message: "Enviamos um link para seu e-mail. Abra o link para criar uma nova senha.",
  };
}

export async function updatePassword(password) {
  await ensureSupabaseClient();
  if (!supabase) {
    return { ok: false, message: supabaseUnavailableMessage() };
  }

  const { data, error } = await supabase.auth.updateUser({ password });

  if (error) {
    return { ok: false, message: error.message || "Não foi possível alterar a senha." };
  }

  if (data?.user) {
    const pendingOwnerRegistration = loadPendingOwnerRegistration(data.user.email);
    await syncAuthenticatedUser(data.user, pendingOwnerRegistration || {});
    if (pendingOwnerRegistration) clearPendingOwnerRegistration();
  }

  return { ok: true, message: "Senha alterada com sucesso." };
}

export async function logout() {
  await ensureSupabaseClient();
  if (supabase) {
    await supabase.auth.signOut();
  }
  clearBrowserPrivateData();
}

export async function switchActiveCompany(companyId) {
  await ensureSupabaseClient();
  if (!supabase) return { ok: false, message: supabaseUnavailableMessage() };

  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error || !session?.user) {
    return { ok: false, message: "Sua sessão expirou. Saia e entre novamente." };
  }

  const memberships = await fetchMemberships(session.user);
  const membership = memberships.find((item) => item.company_id === companyId);

  if (!membership) {
    return { ok: false, message: "Você não tem acesso a esta empresa." };
  }

  syncLocalState(session.user, membership, memberships);
  return { ok: true };
}

export function listenToAuthChanges() {
  ensureSupabaseClient().then((client) => {
    if (!client) return;

    client.auth.onAuthStateChange((_event, session) => {
      setTimeout(() => {
        if (session?.user) {
          syncAuthenticatedUser(session.user).finally(() => {
            window.dispatchEvent(new CustomEvent("auth:changed"));
          });
          return;
        }

        clearBrowserPrivateData();
        window.dispatchEvent(new CustomEvent("auth:changed"));
      }, 0);
    });
  });
}
