import { supabase } from "./auth.js";
import { loadState, updateState } from "./store.js";
import { syncProductsFromSupabase } from "./productsApi.js";
import { canWriteBySubscription, hasPermission, subscriptionBlockedMessage } from "./utils.js";

let loadedCompanyId = "";
let loadingPromise = null;

function toAppMovement(row) {
  return {
    id: row.id,
    date: row.created_at,
    productId: row.product_id,
    type: row.type,
    qty: Number(row.qty || 0),
    reason: row.reason || "",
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
    return { ok: false, message: "Sua sessão expirou. Saia e entre novamente antes de movimentar estoque." };
  }

  return { ok: true, user: session.user };
}

export async function syncStockMovementsFromSupabase({ force = false } = {}) {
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
      .from("stock_movements")
      .select("*")
      .eq("company_id", companyId)
      .order("created_at", { ascending: false })
      .limit(200);

    loadingPromise = null;

    if (error) {
      return { ok: false, message: error.message || "Não foi possível carregar movimentos." };
    }

    updateState((state) => {
      state.stockMovements = (data || []).map(toAppMovement);
    });
    loadedCompanyId = companyId;
    return { ok: true };
  })();

  return loadingPromise;
}

export async function registerStockMovementInSupabase({ productId, type, qty, reason }) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };
  if (!hasPermission(currentLocalUser(), "manageStock")) return { ok: false, message: "Seu cargo não permite movimentar estoque." };
  if (!canWriteBySubscription(loadState())) return { ok: false, message: subscriptionBlockedMessage(loadState()) };

  const session = await requireSupabaseSession();
  if (!session.ok) return session;

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };

  const { data, error } = await supabase
    .rpc("register_stock_movement", {
      p_company_id: companyId,
      p_product_id: productId,
      p_type: type,
      p_qty: Number(qty || 0),
      p_reason: reason || null,
    })
    .single();

  if (error) return { ok: false, message: error.message || "Não foi possível registrar movimento." };

  await Promise.all([syncProductsFromSupabase({ force: true }), syncStockMovementsFromSupabase({ force: true })]);

  return {
    ok: true,
    movement: {
      id: data.movement_id,
      date: data.movement_created_at,
      productId: data.product_id,
      type: data.movement_type,
      qty: Number(data.movement_qty || 0),
      reason: data.movement_reason || "",
    },
    newStock: Number(data.new_stock || 0),
  };
}
