import { supabase } from "./auth.js";
import { loadState, updateState } from "./store.js";

let loadedAuditCompanyId = "";
let auditFingerprint = "";
let auditLoadingPromise = null;

function companyIdFromState() {
  return loadState().settings.companyId;
}

async function requireSupabaseSession() {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error || !session?.user) {
    return { ok: false, message: "Sua sessão expirou. Saia e entre novamente para ver a auditoria." };
  }

  return { ok: true, user: session.user };
}

function toAppAudit(row, membersByUserId) {
  const member = row.user_id ? membersByUserId.get(row.user_id) : null;
  return {
    id: row.id,
    date: row.created_at,
    userId: row.user_id || "system",
    userName: member?.name || "Sistema",
    role: member?.role || "owner",
    action: row.action,
    detail: row.detail || "",
    tone: row.tone || "info",
  };
}

export async function syncAuditLogsFromSupabase({ force = false } = {}) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };

  if (!force && loadedAuditCompanyId === companyId) return { ok: true, updated: false };
  if (auditLoadingPromise) return auditLoadingPromise;

  auditLoadingPromise = (async () => {
    const session = await requireSupabaseSession();
    if (!session.ok) {
      auditLoadingPromise = null;
      return session;
    }

    const [{ data: logs, error: logsError }, { data: members, error: membersError }] = await Promise.all([
      supabase.from("audit_logs").select("*").eq("company_id", companyId).order("created_at", { ascending: false }).limit(80),
      supabase.from("company_users").select("user_id, name, role").eq("company_id", companyId),
    ]);

    auditLoadingPromise = null;

    if (logsError) {
      return { ok: false, message: logsError.message || "Não foi possível carregar auditoria." };
    }

    if (membersError) {
      return { ok: false, message: membersError.message || "Não foi possível carregar responsáveis da auditoria." };
    }

    const membersByUserId = new Map();
    (members || []).forEach((member) => {
      if (member.user_id) membersByUserId.set(member.user_id, member);
    });

    const auditLogs = (logs || []).map((log) => toAppAudit(log, membersByUserId));
    const nextFingerprint = auditLogs.map((log) => `${log.id}:${log.date}`).join("|");
    const updated = nextFingerprint !== auditFingerprint || loadedAuditCompanyId !== companyId;

    if (updated) {
      updateState((state) => {
        state.auditLogs = auditLogs;
      });
      auditFingerprint = nextFingerprint;
      loadedAuditCompanyId = companyId;
    }

    return { ok: true, updated };
  })();

  return auditLoadingPromise;
}
