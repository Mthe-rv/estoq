import { supabase } from "./auth.js";
import { loadState, updateState } from "./store.js";
import { canWriteBySubscription, hasPermission, subscriptionBlockedMessage } from "./utils.js";

let loadedCompanyId = "";
let loadingPromise = null;

function toAppCustomer(row) {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone || "",
    email: row.email || "",
    documentType: row.document_type || "nao_informado",
    document: row.document || "",
    city: row.city || "",
    address: row.address || "",
    street: row.street || "",
    number: row.number || "",
    district: row.district || "",
    complement: row.complement || "",
    zipCode: row.zip_code || "",
    notes: row.notes || "",
  };
}

function toDbCustomer(customer, companyId) {
  const documentType = customer.documentType || "nao_informado";
  return {
    company_id: companyId,
    name: customer.name,
    phone: customer.phone || null,
    email: customer.email || null,
    document_type: documentType,
    document: documentType === "nao_informado" ? null : customer.document || null,
    city: customer.city || null,
    address: customer.address || [customer.street, customer.number, customer.district, customer.complement].filter(Boolean).join(", ") || null,
    street: customer.street || null,
    number: customer.number || null,
    district: customer.district || null,
    complement: customer.complement || null,
    zip_code: customer.zipCode || null,
    notes: customer.notes || null,
  };
}

function companyIdFromState() {
  return loadState().settings.companyId;
}

function currentLocalUser() {
  const state = loadState();
  return state.users.find((user) => user.id === state.session);
}

async function requireSupabaseSession() {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error || !session?.user) {
    return { ok: false, message: "Sua sessão expirou. Saia e entre novamente antes de cadastrar clientes." };
  }

  return { ok: true, user: session.user };
}

export async function syncCustomersFromSupabase({ force = false } = {}) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };

  if (!force && loadedCompanyId === companyId) return { ok: true };
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    const session = await requireSupabaseSession();
    if (!session.ok) {
      loadingPromise = null;
      return session;
    }

    const { data, error } = await supabase
      .from("customers")
      .select("*")
      .eq("company_id", companyId)
      .order("created_at", { ascending: false });

    loadingPromise = null;

    if (error) {
      return { ok: false, message: error.message || "Não foi possível carregar clientes." };
    }

    updateState((state) => {
      state.customers = (data || []).map(toAppCustomer);
    });
    loadedCompanyId = companyId;
    return { ok: true };
  })();

  return loadingPromise;
}

export async function saveCustomerToSupabase(customer, customerId = null) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };
  if (!hasPermission(currentLocalUser(), "manageCustomers")) return { ok: false, message: "Seu cargo não permite cadastrar clientes." };
  if (!canWriteBySubscription(loadState())) return { ok: false, message: subscriptionBlockedMessage(loadState()) };

  const name = customer.name?.trim();
  if (!name) return { ok: false, message: "Informe o nome do cliente." };

  const session = await requireSupabaseSession();
  if (!session.ok) return session;

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };

  const payload = toDbCustomer({ ...customer, name }, companyId);
  const request = customerId
    ? supabase.from("customers").update(payload).eq("id", customerId).eq("company_id", companyId).select("*").single()
    : supabase.from("customers").insert(payload).select("*").single();

  const { data, error } = await request;
  if (error) return { ok: false, message: error.message || "Não foi possível salvar cliente." };

  const appCustomer = toAppCustomer(data);
  updateState((state) => {
    const index = state.customers.findIndex((item) => item.id === appCustomer.id);
    if (index >= 0) {
      state.customers[index] = appCustomer;
    } else {
      state.customers.unshift(appCustomer);
    }
  });

  loadedCompanyId = companyId;
  return { ok: true, customer: appCustomer };
}
