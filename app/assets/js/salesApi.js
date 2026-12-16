import { supabase } from "./auth.js";
import { syncStockMovementsFromSupabase } from "./inventoryApi.js";
import { syncProductsFromSupabase } from "./productsApi.js";
import { loadState, updateState } from "./store.js";
import { canWriteBySubscription, hasPermission, subscriptionBlockedMessage } from "./utils.js";

let loadedSalesCompanyId = "";
let loadedFinanceCompanyId = "";
let salesLoadingPromise = null;
let financeLoadingPromise = null;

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
    return { ok: false, message: "Sua sessão expirou. Saia e entre novamente antes de vender." };
  }

  return { ok: true, user: session.user };
}

function toAppSale(row, itemsBySale) {
  return {
    id: row.id,
    date: row.created_at,
    customerId: row.customer_id || "walkin",
    items: itemsBySale.get(row.id) || [],
    payment: row.payment,
    status: row.status || "paid",
    total: Number(row.total || 0),
    discountAmount: Number(row.discount_amount || 0),
    sellerId: row.seller_id || "",
    sellerCommissionRate: Number(row.seller_commission_rate || 0),
    sellerCommissionAmount: Number(row.seller_commission_amount || 0),
  };
}

function toAppSaleItem(row) {
  return {
    productId: row.product_id,
    qty: Number(row.qty || 0),
    price: Number(row.price || 0),
    cost: Number(row.cost || 0),
  };
}

function toAppCashMovement(row) {
  return {
    id: row.id,
    saleId: row.sale_id || "",
    purchaseId: row.purchase_id || "",
    date: row.created_at,
    type: row.type,
    description: row.description,
    amount: Number(row.amount || 0),
    payment: row.payment || "",
  };
}

function toAppReceivable(row) {
  return {
    id: row.id,
    saleId: row.sale_id || "",
    customerId: row.customer_id || "walkin",
    date: row.created_at,
    dueDate: row.due_date || "",
    amount: Number(row.amount || 0),
    status: row.status || "open",
    paidAt: row.paid_at || "",
    payment: row.payment || "",
    description: row.description || "",
  };
}

function toAppCashClosing(row) {
  return {
    id: row.id,
    date: row.created_at,
    openingAmount: Number(row.opening_amount || 0),
    expectedAmount: Number(row.expected_amount || 0),
    countedAmount: Number(row.counted_amount || 0),
    difference: Number(row.difference || 0),
    responsible: row.responsible || "",
    notes: row.notes || "",
  };
}

export async function syncSalesFromSupabase({ force = false } = {}) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };

  if (!force && loadedSalesCompanyId === companyId) return { ok: true };
  if (salesLoadingPromise) return salesLoadingPromise;

  salesLoadingPromise = (async () => {
    const session = await requireSupabaseSession();
    if (!session.ok) {
      salesLoadingPromise = null;
      return session;
    }

    const [{ data: sales, error: salesError }, { data: items, error: itemsError }] = await Promise.all([
      supabase.from("sales").select("*").eq("company_id", companyId).order("created_at", { ascending: false }).limit(200),
      supabase.from("sale_items").select("*").eq("company_id", companyId).order("created_at", { ascending: false }).limit(500),
    ]);

    salesLoadingPromise = null;

    if (salesError || itemsError) {
      return { ok: false, message: salesError?.message || itemsError?.message || "Não foi possível carregar vendas." };
    }

    const itemsBySale = new Map();
    (items || []).forEach((item) => {
      const list = itemsBySale.get(item.sale_id) || [];
      list.push(toAppSaleItem(item));
      itemsBySale.set(item.sale_id, list);
    });

    updateState((state) => {
      state.sales = (sales || []).map((sale) => toAppSale(sale, itemsBySale));
    });
    loadedSalesCompanyId = companyId;
    return { ok: true };
  })();

  return salesLoadingPromise;
}

export async function syncFinanceFromSupabase({ force = false } = {}) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };

  if (!force && loadedFinanceCompanyId === companyId) return { ok: true };
  if (financeLoadingPromise) return financeLoadingPromise;

  financeLoadingPromise = (async () => {
    const session = await requireSupabaseSession();
    if (!session.ok) {
      financeLoadingPromise = null;
      return session;
    }

    const [
      { data: cash, error: cashError },
      { data: receivables, error: receivablesError },
      { data: closings, error: closingsError },
    ] = await Promise.all([
      supabase.from("cash_movements").select("*").eq("company_id", companyId).order("created_at", { ascending: false }).limit(300),
      supabase.from("accounts_receivable").select("*").eq("company_id", companyId).order("created_at", { ascending: false }).limit(300),
      supabase.from("cash_closings").select("*").eq("company_id", companyId).order("created_at", { ascending: false }).limit(100),
    ]);

    financeLoadingPromise = null;

    if (cashError || receivablesError || closingsError) {
      return { ok: false, message: cashError?.message || receivablesError?.message || closingsError?.message || "Não foi possível carregar caixa." };
    }

    updateState((state) => {
      state.cashMovements = (cash || []).map(toAppCashMovement);
      state.accountsReceivable = (receivables || []).map(toAppReceivable);
      state.cashClosings = (closings || []).map(toAppCashClosing);
    });
    loadedFinanceCompanyId = companyId;
    return { ok: true };
  })();

  return financeLoadingPromise;
}

export async function syncSalesContext({ force = false } = {}) {
  return Promise.all([
    syncProductsFromSupabase({ force }),
    syncStockMovementsFromSupabase({ force }),
    syncSalesFromSupabase({ force }),
    syncFinanceFromSupabase({ force }),
  ]);
}

export async function registerSaleCartInSupabase({ items, customerId, payment, dueDate, sellerId, sellerCommissionRate = 0, discountAmount = 0 }) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };
  if (!hasPermission(currentLocalUser(), "createSale")) return { ok: false, message: "Seu cargo não permite registrar vendas." };
  if (!canWriteBySubscription(loadState())) return { ok: false, message: subscriptionBlockedMessage(loadState()) };

  const session = await requireSupabaseSession();
  if (!session.ok) return session;

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };

  const saleItems = (items || [])
    .map((item) => ({
      product_id: item.productId,
      qty: Number(item.qty || 0),
    }))
    .filter((item) => item.product_id && item.qty > 0);

  if (!saleItems.length) return { ok: false, message: "Adicione pelo menos um produto na venda." };

  const { data, error } = await supabase
    .rpc("register_sale_cart", {
      p_company_id: companyId,
      p_items: saleItems,
      p_customer_id: customerId && customerId !== "walkin" ? customerId : null,
      p_payment: payment,
      p_due_date: dueDate || null,
      p_seller_id: sellerId || null,
      p_seller_commission_rate: Number(sellerCommissionRate || 0),
      p_discount_amount: Number(discountAmount || 0),
    })
    .single();

  if (error) return { ok: false, message: error.message || "Não foi possível registrar venda." };

  await syncSalesContext({ force: true });

  return {
    ok: true,
    saleId: data.sale_id,
    total: Number(data.sale_total || 0),
    status: data.sale_status,
    newStock: Number(data.new_stock || 0),
  };
}

export async function registerSaleInSupabase({ productId, customerId, qty, payment, dueDate, sellerId, sellerCommissionRate = 0 }) {
  return registerSaleCartInSupabase({
    items: [{ productId, qty }],
    customerId,
    payment,
    dueDate,
    sellerId,
    sellerCommissionRate,
    discountAmount: 0,
  });
}

export async function reverseSaleInSupabase({ saleId, action, reason }) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };
  if (!hasPermission(currentLocalUser(), "reverseSale")) return { ok: false, message: "Seu cargo não permite cancelar ou estornar vendas." };
  if (!canWriteBySubscription(loadState())) return { ok: false, message: subscriptionBlockedMessage(loadState()) };

  const session = await requireSupabaseSession();
  if (!session.ok) return session;

  const { data, error } = await supabase
    .rpc("reverse_sale", {
      p_sale_id: saleId,
      p_action: action,
      p_reason: reason || null,
    })
    .single();

  if (error) return { ok: false, message: error.message || "Não foi possível alterar venda." };

  await syncSalesContext({ force: true });
  return { ok: true, saleId: data.reversed_sale_id, status: data.new_status };
}
