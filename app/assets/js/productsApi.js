import { supabase } from "./auth.js";
import { loadState, updateState } from "./store.js";
import { canWriteBySubscription, hasPermission, isPlanLimitReached, planLimitText, subscriptionBlockedMessage } from "./utils.js";

let loadedCompanyId = "";
let loadingPromise = null;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function friendlyProductError(error) {
  const message = error?.message || "";
  if (message.includes("Limite de produtos do plano atingido")) {
    return "Limite de produtos do plano atingido.";
  }
  return message || "Não foi possível salvar produto.";
}

function toAppProduct(row) {
  return {
    id: row.id,
    name: row.name,
    category: row.category || "",
    sku: row.sku || "",
    unit: row.unit || "un",
    price: Number(row.price || 0),
    cost: Number(row.cost || 0),
    stock: Number(row.stock || 0),
    minStock: Number(row.min_stock || 0),
    barcode: row.barcode || "",
    active: row.active !== false,
    ncm: row.ncm || "",
    cfop: row.cfop || "",
    supplierId: row.supplier_id || "",
    expirationDate: row.expiration_date || "",
    expiryDiscountPercent: Number(row.expiry_discount_percent || 0),
    expiryDiscountDaysBefore: Number(row.expiry_discount_days_before ?? 30),
  };
}

function toDbProduct(product, companyId) {
  return {
    company_id: companyId,
    name: product.name,
    category: product.category || null,
    sku: product.sku || null,
    unit: product.unit || "un",
    price: Number(product.price || 0),
    cost: Number(product.cost || 0),
    stock: Number(product.stock || 0),
    min_stock: Number(product.minStock || 0),
    barcode: product.barcode?.trim() || null,
    active: product.active !== false,
    ncm: product.ncm || null,
    cfop: product.cfop || null,
    supplier_id: product.supplierId || null,
    expiration_date: product.expirationDate || null,
    expiry_discount_percent: Number(product.expiryDiscountPercent || 0),
    expiry_discount_days_before: Math.min(3650, Math.max(0, Number(product.expiryDiscountDaysBefore ?? 30))),
  };
}

function normalizeCodeForLookup(value) {
  return String(value || "").trim();
}

function updateLocalProduct(appProduct) {
  updateState((state) => {
    const index = state.products.findIndex((item) => item.id === appProduct.id);
    if (index >= 0) {
      state.products[index] = appProduct;
    } else {
      state.products.unshift(appProduct);
    }
  });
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
    return { ok: false, message: "Sua sessão expirou. Saia e entre novamente antes de cadastrar produtos." };
  }

  return { ok: true, user: session.user };
}

async function uploadLocalProducts(companyId, localProducts) {
  if (!hasPermission(currentLocalUser(), "manageProducts")) {
    return { ok: true, count: 0 };
  }

  if (!canWriteBySubscription(loadState())) {
    return { ok: false, message: subscriptionBlockedMessage(loadState()) };
  }

  const pendingProducts = localProducts.filter((product) => product?.name && !uuidPattern.test(String(product.id || "")));
  if (!pendingProducts.length) return { ok: true, count: 0 };

  const savedProducts = localProducts.filter((product) => product?.name && uuidPattern.test(String(product.id || ""))).length;
  if (isPlanLimitReached(loadState(), "maxProducts", savedProducts + pendingProducts.length - 1)) {
    return { ok: false, message: `Seu plano permite até ${planLimitText(loadState(), "maxProducts")} produtos.` };
  }

  const rows = pendingProducts.map((product) => toDbProduct(product, companyId));
  const { error } = await supabase.from("products").insert(rows);

  if (error) {
    return {
      ok: false,
      message: error.message || "Não foi possível enviar produtos locais para o Supabase.",
    };
  }

  return { ok: true, count: pendingProducts.length };
}

export async function syncProductsFromSupabase({ force = false } = {}) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };

  const localProducts = loadState().products || [];
  const hasPendingLocalProducts = localProducts.some((product) => product?.name && !uuidPattern.test(String(product.id || "")));

  if (!force && loadedCompanyId === companyId && !hasPendingLocalProducts) return { ok: true };
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    const session = await requireSupabaseSession();
    if (!session.ok) {
      loadingPromise = null;
      return session;
    }

    const localUpload = await uploadLocalProducts(companyId, localProducts);
    if (!localUpload.ok) {
      loadingPromise = null;
      return localUpload;
    }

    const { data, error } = await supabase
      .from("products")
      .select("*")
      .eq("company_id", companyId)
      .order("created_at", { ascending: false });

    loadingPromise = null;

    if (error) {
      return { ok: false, message: error.message || "Não foi possível carregar produtos." };
    }

    updateState((state) => {
      state.products = (data || []).map(toAppProduct);
    });
    loadedCompanyId = companyId;
    return { ok: true };
  })();

  return loadingPromise;
}

export async function saveProductToSupabase(product, productId = null) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };
  if (!hasPermission(currentLocalUser(), "manageProducts")) return { ok: false, message: "Seu cargo não permite alterar produtos." };
  if (!canWriteBySubscription(loadState())) return { ok: false, message: subscriptionBlockedMessage(loadState()) };

  const session = await requireSupabaseSession();
  if (!session.ok) return session;

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };

  if (!productId && isPlanLimitReached(loadState(), "maxProducts", loadState().products.length)) {
    return { ok: false, message: `Seu plano permite até ${planLimitText(loadState(), "maxProducts")} produtos.` };
  }

  const payload = toDbProduct(product, companyId);
  const barcode = normalizeCodeForLookup(payload.barcode);
  if (barcode) {
    let duplicateQuery = supabase.from("products").select("id,name").eq("company_id", companyId).eq("barcode", barcode).limit(1);
    if (productId) duplicateQuery = duplicateQuery.neq("id", productId);

    const { data: duplicate, error: duplicateError } = await duplicateQuery.maybeSingle();
    if (duplicateError) return { ok: false, message: duplicateError.message || "Não foi possível validar o código de barras." };
    if (duplicate) return { ok: false, message: `Produto já cadastrado com este código: ${duplicate.name}.` };
  }

  const request = productId
    ? supabase.from("products").update(payload).eq("id", productId).eq("company_id", companyId).select("*").single()
    : supabase.from("products").insert(payload).select("*").single();

  const { data, error } = await request;
  if (error) return { ok: false, message: friendlyProductError(error) };

  const appProduct = toAppProduct(data);
  updateLocalProduct(appProduct);

  loadedCompanyId = companyId;
  return { ok: true, product: appProduct };
}

export async function findProductByBarcodeInSupabase(code) {
  const barcode = normalizeCodeForLookup(code);
  if (!barcode) return { ok: false, message: "Produto não cadastrado." };

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };

  if (!supabase) {
    const product = (loadState().products || []).find((item) => normalizeCodeForLookup(item.barcode) === barcode) || null;
    return { ok: true, product };
  }

  const session = await requireSupabaseSession();
  if (!session.ok) return session;

  const { data, error } = await supabase
    .from("products")
    .select("*")
    .eq("company_id", companyId)
    .eq("barcode", barcode)
    .maybeSingle();

  if (error) return { ok: false, message: error.message || "Não foi possível buscar produto pelo código." };
  if (!data) return { ok: true, product: null };

  const product = toAppProduct(data);
  updateLocalProduct(product);
  loadedCompanyId = companyId;
  return { ok: true, product };
}

export async function deleteProductFromSupabase(productId) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };
  if (!hasPermission(currentLocalUser(), "manageProducts")) return { ok: false, message: "Seu cargo não permite excluir produtos." };
  if (!canWriteBySubscription(loadState())) return { ok: false, message: subscriptionBlockedMessage(loadState()) };

  const session = await requireSupabaseSession();
  if (!session.ok) return session;

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };

  const { error } = await supabase.from("products").delete().eq("id", productId).eq("company_id", companyId);
  if (error) return { ok: false, message: error.message || "Não foi possível excluir produto." };

  updateState((state) => {
    state.products = state.products.filter((product) => product.id !== productId);
  });

  return { ok: true };
}
