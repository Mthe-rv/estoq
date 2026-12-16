import { supabase, switchActiveCompany } from "./auth.js";
import { applyTheme, canWriteBySubscription, hasPermission, hasPlanFeature, isPlanLimitReached, isTrialActive, planLimitText, planRules, savedThemePreference, subscriptionBlockedMessage, subscriptionStatus } from "./utils.js";
import { loadState, updateState } from "./store.js";

function companyIdFromState() {
  return loadState().settings.companyId;
}

function currentLocalUser() {
  const state = loadState();
  return state.users.find((user) => user.id === state.session);
}

const companySelectFields =
  "id, name, owner_name, plan, subscription_status, currency, pix_key, low_stock_default, theme, trial_ends_at, demo_access, created_at, company_code, payment_provider, wiven_offer_code, wiven_subscription_id, wiven_subscription_status, wiven_checkout_session_id, wiven_transaction_id, wiven_subscription_started_at, document_type, document";

async function requireSupabaseSession() {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error || !session?.user) {
    return { ok: false, message: "Sua sessão expirou. Saia e entre novamente." };
  }

  return { ok: true, user: session.user };
}

function syncCompanyToLocal(company) {
  const preferredTheme = savedThemePreference();
  updateState((state) => {
    state.settings.companyName = company.name || state.settings.companyName;
    state.settings.ownerName = company.owner_name || state.settings.ownerName;
    state.settings.plan = company.plan || state.settings.plan || "professional";
    state.settings.subscriptionStatus = company.subscription_status || state.settings.subscriptionStatus || "trial";
    state.settings.trialEndsAt = company.trial_ends_at || state.settings.trialEndsAt || "";
    state.settings.demoAccess = Boolean(company.demo_access);
    state.settings.paymentProvider = company.payment_provider || "";
    state.settings.wivenOfferCode = company.wiven_offer_code || "";
    state.settings.wivenSubscriptionId = company.wiven_subscription_id || "";
    state.settings.wivenSubscriptionStatus = company.wiven_subscription_status || "";
    state.settings.wivenCheckoutSessionId = company.wiven_checkout_session_id || "";
    state.settings.wivenTransactionId = company.wiven_transaction_id || "";
    state.settings.wivenSubscriptionStartedAt = company.wiven_subscription_started_at || "";
    state.settings.companyDocumentType = company.document_type || "";
    state.settings.companyDocument = company.document || "";
    state.settings.companyCode = company.company_code || state.settings.companyCode || "";
    state.settings.companyCreatedAt = company.created_at || state.settings.companyCreatedAt || new Date().toISOString();
    state.settings.currency = company.currency || state.settings.currency || "BRL";
    state.settings.pixKey = company.pix_key || "";
    state.settings.theme = preferredTheme || company.theme || state.settings.theme || "light";
    state.settings.lowStockDefault = Number(company.low_stock_default || state.settings.lowStockDefault || 8);
  });
  applyTheme(preferredTheme || loadState().settings.theme || company.theme || "light");
}

export async function syncCompanySettingsFromSupabase() {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };

  const session = await requireSupabaseSession();
  if (!session.ok) return session;

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };

  const { data, error } = await supabase
    .from("companies")
    .select(companySelectFields)
    .eq("id", companyId)
    .single();

  if (error) return { ok: false, message: error.message || "Não foi possível carregar ajustes da empresa." };

  syncCompanyToLocal(data);
  return { ok: true };
}

export async function updateCompanySettingsInSupabase({ companyName, ownerName, currency, theme, pixKey }) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };
  if (!hasPermission(currentLocalUser(), "manageCompanySettings")) return { ok: false, message: "Seu cargo não permite alterar ajustes da empresa." };

  const session = await requireSupabaseSession();
  if (!session.ok) return session;

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };

  const { data, error } = await supabase
    .from("companies")
    .update({
      name: companyName,
      owner_name: ownerName,
      currency,
      theme,
      pix_key: pixKey || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", companyId)
    .select(companySelectFields)
    .single();

  if (error) return { ok: false, message: error.message || "Não foi possível salvar ajustes da empresa." };

  syncCompanyToLocal(data);
  return { ok: true };
}

export async function updateCompanyPlanInSupabase(plan) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };
  if (!hasPermission(currentLocalUser(), "manageSubscription")) return { ok: false, message: "Seu cargo não permite alterar assinatura." };

  const session = await requireSupabaseSession();
  if (!session.ok) return session;

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };
  const state = loadState();
  const rules = planRules[plan];
  if (!rules) return { ok: false, message: "Plano inválido." };
  if (rules.maxProducts !== Infinity && state.products.length > rules.maxProducts) {
    return { ok: false, message: `Sua empresa tem ${state.products.length} produtos e este plano permite ${rules.maxProducts}.` };
  }
  if (rules.maxUsers !== Infinity && state.users.length > rules.maxUsers) {
    return { ok: false, message: `Sua empresa tem ${state.users.length} usuários e este plano permite ${rules.maxUsers}.` };
  }

  return { ok: false, message: "Alteração de plano deve ser feita pela checkout seguro da Wiven." };
}

export async function createCompanyInSupabase({ companyName, ownerName }) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };
  if (!hasPermission(currentLocalUser(), "createCompany")) return { ok: false, message: "Seu cargo não permite criar empresas." };
  if (!canWriteBySubscription(loadState())) return { ok: false, message: subscriptionBlockedMessage(loadState()) };
  const state = loadState();
  const companyCount = Math.max(1, state.companies?.length || 1);
  if (!hasPlanFeature(state, "multiCompany")) return { ok: false, message: "Criar várias empresas está disponível apenas no Premium." };
  if (subscriptionStatus(state) !== "active" && !isTrialActive(state)) return { ok: false, message: "Para criar várias empresas, ative a assinatura Premium." };
  if (isPlanLimitReached(state, "maxCompanies", companyCount)) {
    return { ok: false, message: `Seu plano permite até ${planLimitText(state, "maxCompanies")} empresa(s).` };
  }

  const session = await requireSupabaseSession();
  if (!session.ok) return session;

  const { data, error } = await supabase.rpc("create_company_for_owner", {
    company_name: companyName,
    owner_name: ownerName || loadState().settings.ownerName || session.user.email,
  });

  if (error) return { ok: false, message: error.message || "Não foi possível criar a empresa." };

  const switched = await switchActiveCompany(data);
  if (!switched.ok) return switched;

  return { ok: true, companyId: data };
}
