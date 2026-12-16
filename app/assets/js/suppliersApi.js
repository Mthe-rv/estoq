import { supabase } from "./auth.js";
import { syncFinanceFromSupabase } from "./salesApi.js";
import { syncStockMovementsFromSupabase } from "./inventoryApi.js";
import { syncProductsFromSupabase } from "./productsApi.js";
import { loadState, updateState } from "./store.js";
import { canWriteBySubscription, hasPermission, subscriptionBlockedMessage } from "./utils.js";

let loadedCompanyId = "";
let loadingPromise = null;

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

function toAppSupplier(row) {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone || "",
    document: row.document || "",
    contact: row.contact || "",
    email: row.email || row.contact || "",
    address: row.address || "",
    street: row.street || "",
    number: row.number || "",
    district: row.district || "",
    complement: row.complement || "",
    notes: row.notes || "",
  };
}

function toAppPurchase(row) {
  return {
    id: row.id,
    date: row.created_at,
    supplierId: row.supplier_id || "",
    productId: row.product_id,
    qty: Number(row.qty || 0),
    unitCost: Number(row.unit_cost || 0),
    total: Number(row.total || 0),
    payment: row.payment || "",
  };
}

export async function syncSuppliersFromSupabase({ force = false } = {}) {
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

    const [{ data: suppliers, error: suppliersError }, { data: purchases, error: purchasesError }] = await Promise.all([
      supabase.from("suppliers").select("*").eq("company_id", companyId).order("created_at", { ascending: false }).limit(300),
      supabase.from("purchases").select("*").eq("company_id", companyId).order("created_at", { ascending: false }).limit(300),
    ]);

    loadingPromise = null;

    if (suppliersError || purchasesError) {
      return { ok: false, message: suppliersError?.message || purchasesError?.message || "Não foi possível carregar fornecedores." };
    }

    updateState((state) => {
      state.suppliers = (suppliers || []).map(toAppSupplier);
      state.purchases = (purchases || []).map(toAppPurchase);
    });
    loadedCompanyId = companyId;
    return { ok: true };
  })();

  return loadingPromise;
}

export async function saveSupplierToSupabase(payload) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };
  if (!hasPermission(currentLocalUser(), "manageSuppliers")) return { ok: false, message: "Seu cargo não permite cadastrar fornecedores." };
  if (!canWriteBySubscription(loadState())) return { ok: false, message: subscriptionBlockedMessage(loadState()) };

  const name = payload.name?.trim();
  if (!name) return { ok: false, message: "Informe o nome do fornecedor." };

  const session = await requireSupabaseSession();
  if (!session.ok) return session;

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };

  const { error } = await supabase.from("suppliers").insert({
    company_id: companyId,
    name,
    phone: payload.phone || null,
    document: payload.document || null,
    contact: payload.email || payload.contact || null,
    email: payload.email || payload.contact || null,
    address: payload.address || [payload.street, payload.number, payload.district, payload.complement].filter(Boolean).join(", ") || null,
    street: payload.street || null,
    number: payload.number || null,
    district: payload.district || null,
    complement: payload.complement || null,
    notes: payload.notes || null,
  });

  if (error) return { ok: false, message: error.message || "Não foi possível cadastrar fornecedor." };

  await syncSuppliersFromSupabase({ force: true });
  return { ok: true };
}

export async function registerPurchaseInSupabase({ supplierId, productId, qty, unitCost, payment }) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };
  if (!hasPermission(currentLocalUser(), "manageSuppliers")) return { ok: false, message: "Seu cargo não permite registrar compras." };
  if (!canWriteBySubscription(loadState())) return { ok: false, message: subscriptionBlockedMessage(loadState()) };

  const normalizedQty = Number(qty || 0);
  const normalizedUnitCost = Number(unitCost || 0);
  if (!supplierId) return { ok: false, message: "Selecione um fornecedor." };
  if (!productId) return { ok: false, message: "Selecione um produto." };
  if (!normalizedQty || normalizedQty <= 0) return { ok: false, message: "Informe uma quantidade maior que zero." };
  if (normalizedUnitCost < 0) return { ok: false, message: "O custo não pode ser negativo." };

  const session = await requireSupabaseSession();
  if (!session.ok) return session;

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };

  const { error } = await supabase.rpc("register_purchase", {
    p_company_id: companyId,
    p_supplier_id: supplierId || null,
    p_product_id: productId,
    p_qty: normalizedQty,
    p_unit_cost: normalizedUnitCost,
    p_payment: payment,
  });

  if (error) return { ok: false, message: error.message || "Não foi possível registrar compra." };

  await Promise.all([
    syncSuppliersFromSupabase({ force: true }),
    syncProductsFromSupabase({ force: true }),
    syncStockMovementsFromSupabase({ force: true }),
    syncFinanceFromSupabase({ force: true }),
  ]);
  return { ok: true };
}
