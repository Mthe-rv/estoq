import { supabase } from "./auth.js";
import { loadState, updateState } from "./store.js";
import { hasPermission } from "./utils.js";

let loadingPromise = null;

function companyIdFromState() {
  return loadState().settings.companyId;
}

async function requireSupabaseSession() {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error || !session?.user) {
    return { ok: false, message: "Sua sessão expirou. Saia e entre novamente." };
  }

  return { ok: true };
}

export async function syncReportSnapshotFromSupabase({ period = "month", force = false } = {}) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };

  const state = loadState();
  const user = state.users.find((item) => item.id === state.session);
  if (!hasPermission(user, "viewReports")) return { ok: false, message: "Seu cargo não permite consultar relatórios." };

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };

  if (!force && state.reportSnapshot?.period === period) return { ok: true };
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    const session = await requireSupabaseSession();
    if (!session.ok) {
      loadingPromise = null;
      return session;
    }

    const { data, error } = await supabase.rpc("get_reports_snapshot", {
      p_company_id: companyId,
      p_period: period,
    });

    loadingPromise = null;

    if (error) return { ok: false, message: error.message || "Não foi possível carregar relatórios." };

    updateState((draft) => {
      draft.reportSnapshot = data;
    });

    return { ok: true, snapshot: data };
  })();

  return loadingPromise;
}
