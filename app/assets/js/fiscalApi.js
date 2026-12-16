import { supabase } from "./auth.js";
import { loadState, updateState } from "./store.js";
import { canWriteBySubscription, hasPermission, subscriptionBlockedMessage } from "./utils.js";

let loadedFiscalCompanyId = "";
let fiscalLoadingPromise = null;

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
    return { ok: false, message: "Sua sessão expirou. Saia e entre novamente." };
  }

  return { ok: true, user: session.user };
}

function toAppFiscalSettings(row = {}) {
  return {
    legalName: row.legal_name || "",
    tradeName: row.trade_name || "",
    cnpj: row.cnpj || "",
    stateRegistration: row.state_registration || "",
    municipalRegistration: row.municipal_registration || "",
    taxRegime: row.tax_regime || "simples",
    address: row.address || "",
    number: row.number || "",
    district: row.district || "",
    city: row.city || "",
    state: row.state || "",
    zipCode: row.zip_code || "",
    ibgeCode: row.ibge_code || "",
    environment: row.environment || "homologação",
    certificateStatus: row.certificate_status || "nao_configurado",
    certificateExpiresAt: row.certificate_expires_at || "",
  };
}

function toAppInvoice(row) {
  return {
    id: row.id,
    saleId: row.sale_id || "",
    customerId: row.customer_id || "walkin",
    model: row.model || "nfce",
    series: row.series || "1",
    number: row.number || "",
    accessKey: row.access_key || "",
    environment: row.environment || "homologação",
    status: row.status || "rascunho",
    total: Number(row.total || 0),
    xmlUrl: row.xml_url || "",
    pdfUrl: row.pdf_url || "",
    notes: row.notes || "",
    errorMessage: row.error_message || "",
    issuedAt: row.issued_at || "",
    canceledAt: row.canceled_at || "",
    date: row.created_at,
  };
}

export async function syncFiscalFromSupabase({ force = false } = {}) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };

  if (!force && loadedFiscalCompanyId === companyId) return { ok: true };
  if (fiscalLoadingPromise) return fiscalLoadingPromise;

  fiscalLoadingPromise = (async () => {
    const session = await requireSupabaseSession();
    if (!session.ok) {
      fiscalLoadingPromise = null;
      return session;
    }

    const [{ data: settings, error: settingsError }, { data: invoices, error: invoicesError }] = await Promise.all([
      supabase.from("fiscal_settings").select("*").eq("company_id", companyId).maybeSingle(),
      supabase.from("fiscal_invoices").select("*").eq("company_id", companyId).order("created_at", { ascending: false }).limit(200),
    ]);

    fiscalLoadingPromise = null;

    if (settingsError || invoicesError) {
      return { ok: false, message: settingsError?.message || invoicesError?.message || "Não foi possível carregar fiscal." };
    }

    updateState((state) => {
      state.fiscalSettings = toAppFiscalSettings(settings || {});
      state.fiscalInvoices = (invoices || []).map(toAppInvoice);
    });
    loadedFiscalCompanyId = companyId;
    return { ok: true };
  })();

  return fiscalLoadingPromise;
}

export async function saveFiscalSettingsInSupabase(payload) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };
  if (!hasPermission(currentLocalUser(), "manageFiscal")) return { ok: false, message: "Seu cargo não permite alterar dados fiscais." };
  if (!canWriteBySubscription(loadState())) return { ok: false, message: subscriptionBlockedMessage(loadState()) };

  const session = await requireSupabaseSession();
  if (!session.ok) return session;

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };

  const { error } = await supabase.from("fiscal_settings").upsert({
    company_id: companyId,
    legal_name: payload.legalName,
    trade_name: payload.tradeName,
    cnpj: payload.cnpj,
    state_registration: payload.stateRegistration,
    municipal_registration: payload.municipalRegistration,
    tax_regime: payload.taxRegime,
    address: payload.address,
    number: payload.number,
    district: payload.district,
    city: payload.city,
    state: payload.state,
    zip_code: payload.zipCode,
    ibge_code: payload.ibgeCode,
    environment: payload.environment,
    certificate_status: payload.certificateStatus,
    certificate_expires_at: payload.certificateExpiresAt || null,
    updated_at: new Date().toISOString(),
  });

  if (error) return { ok: false, message: error.message || "Não foi possível salvar dados fiscais." };

  await syncFiscalFromSupabase({ force: true });
  return { ok: true };
}

export async function createInvoiceFromSaleInSupabase({ saleId, model, notes }) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };
  if (!hasPermission(currentLocalUser(), "manageFiscal")) return { ok: false, message: "Seu cargo não permite criar nota fiscal." };
  if (!canWriteBySubscription(loadState())) return { ok: false, message: subscriptionBlockedMessage(loadState()) };

  const session = await requireSupabaseSession();
  if (!session.ok) return session;

  const { error } = await supabase.rpc("create_fiscal_invoice_from_sale", {
    p_sale_id: saleId,
    p_model: model,
    p_notes: notes || null,
  });

  if (error) return { ok: false, message: error.message || "Não foi possível criar rascunho fiscal." };

  await syncFiscalFromSupabase({ force: true });
  return { ok: true };
}

export async function updateInvoiceStatusInSupabase({ invoiceId, status, accessKey, xmlUrl, pdfUrl, errorMessage }) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };
  if (!hasPermission(currentLocalUser(), "manageFiscal")) return { ok: false, message: "Seu cargo não permite alterar nota fiscal." };
  if (!canWriteBySubscription(loadState())) return { ok: false, message: subscriptionBlockedMessage(loadState()) };

  const session = await requireSupabaseSession();
  if (!session.ok) return session;

  const { error } = await supabase.rpc("update_fiscal_invoice_status", {
    p_invoice_id: invoiceId,
    p_status: status,
    p_access_key: accessKey || null,
    p_xml_url: xmlUrl || null,
    p_pdf_url: pdfUrl || null,
    p_error_message: errorMessage || null,
  });

  if (error) return { ok: false, message: error.message || "Não foi possível atualizar nota fiscal." };

  await syncFiscalFromSupabase({ force: true });
  return { ok: true };
}
