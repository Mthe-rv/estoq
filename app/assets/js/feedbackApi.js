import { supabase } from "./auth.js";
import { loadState, updateState } from "./store.js";

function companyIdFromState() {
  return loadState().settings.companyId;
}

async function currentSession() {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error || !session?.user) {
    return { ok: false, message: "Sua sessão expirou. Entre novamente para enviar o feedback." };
  }

  return { ok: true, session };
}

function saveFeedbackLocally(feedback) {
  updateState((state) => {
    state.planFeedbacks = state.planFeedbacks || [];
    state.planFeedbacks.unshift({
      id: `fb_${Date.now().toString(36)}`,
      date: new Date().toISOString(),
      ...feedback,
    });
  });
}

export async function savePlanFeedbackToSupabase(feedback) {
  if (!supabase) {
    saveFeedbackLocally(feedback);
    return { ok: true, local: true };
  }

  const sessionResult = await currentSession();
  if (!sessionResult.ok) return sessionResult;

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };

  const payload = {
    company_id: companyId,
    user_id: sessionResult.session.user.id,
    plan: feedback.plan,
    rating: feedback.rating ? Number(feedback.rating) : null,
    liked: feedback.liked?.trim() || null,
    improvement: feedback.improvement?.trim() || null,
    suggestion: feedback.suggestion?.trim() || null,
  };

  const { error } = await supabase.from("plan_feedback").insert(payload);
  if (error) {
    saveFeedbackLocally(feedback);
    return { ok: false, message: error.message || "Não foi possível enviar o feedback agora. Salvei localmente." };
  }

  saveFeedbackLocally(feedback);
  return { ok: true };
}
