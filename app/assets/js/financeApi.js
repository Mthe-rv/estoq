import { supabase } from "./auth.js";
import { syncFinanceFromSupabase, syncSalesFromSupabase } from "./salesApi.js";
import { loadState } from "./store.js";
import { canWriteBySubscription, hasPermission, subscriptionBlockedMessage } from "./utils.js";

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
    return { ok: false, message: "Sua sessão expirou. Saia e entre novamente antes de mexer no caixa." };
  }

  return { ok: true, user: session.user };
}

export async function registerCashExpenseInSupabase({ description, amount, payment }) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };
  if (!hasPermission(currentLocalUser(), "manageCash")) return { ok: false, message: "Seu cargo não permite mexer no caixa." };
  if (!canWriteBySubscription(loadState())) return { ok: false, message: subscriptionBlockedMessage(loadState()) };

  const normalizedAmount = Number(amount || 0);
  if (!description?.trim()) return { ok: false, message: "Informe a descrição da despesa." };
  if (!normalizedAmount || normalizedAmount <= 0) return { ok: false, message: "Informe um valor maior que zero para a despesa." };

  const session = await requireSupabaseSession();
  if (!session.ok) return session;

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };

  const { error } = await supabase.from("cash_movements").insert({
    company_id: companyId,
    user_id: session.user.id,
    type: "saida",
    description: description.trim(),
    amount: normalizedAmount,
    payment,
  });

  if (error) return { ok: false, message: error.message || "Não foi possível registrar a despesa." };

  await syncFinanceFromSupabase({ force: true });
  return { ok: true };
}

export async function registerCashClosingInSupabase({ openingAmount, expectedAmount, countedAmount, responsible, notes }) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };
  if (!hasPermission(currentLocalUser(), "manageCash")) return { ok: false, message: "Seu cargo não permite fechar caixa." };
  if (!canWriteBySubscription(loadState())) return { ok: false, message: subscriptionBlockedMessage(loadState()) };

  const normalizedOpening = Number(openingAmount || 0);
  const normalizedExpected = Number(expectedAmount || 0);
  const normalizedCounted = Number(countedAmount || 0);
  if (!responsible?.trim()) return { ok: false, message: "Informe o responsável pelo fechamento." };
  if (normalizedOpening < 0 || normalizedCounted < 0) return { ok: false, message: "Valores do fechamento não podem ser negativos." };

  const session = await requireSupabaseSession();
  if (!session.ok) return session;

  const companyId = companyIdFromState();
  if (!companyId) return { ok: false, message: "Empresa não encontrada." };

  const { error } = await supabase.from("cash_closings").insert({
    company_id: companyId,
    user_id: session.user.id,
    opening_amount: normalizedOpening,
    expected_amount: normalizedExpected,
    counted_amount: normalizedCounted,
    difference: normalizedCounted - normalizedExpected,
    responsible: responsible.trim(),
    notes: notes?.trim() || null,
  });

  if (error) return { ok: false, message: error.message || "Não foi possível registrar o fechamento." };

  await syncFinanceFromSupabase({ force: true });
  return { ok: true };
}

export async function receiveAccountInSupabase({ receivableId, payment }) {
  if (!supabase) return { ok: false, message: "Supabase não configurado." };
  if (!hasPermission(currentLocalUser(), "manageCash")) return { ok: false, message: "Seu cargo não permite receber contas fiado." };
  if (!canWriteBySubscription(loadState())) return { ok: false, message: subscriptionBlockedMessage(loadState()) };

  const session = await requireSupabaseSession();
  if (!session.ok) return session;

  const { data, error } = await supabase
    .rpc("receive_account_receivable", {
      p_receivable_id: receivableId,
      p_payment: payment,
    })
    .single();

  if (error) return { ok: false, message: error.message || "Não foi possível receber esta conta." };

  await Promise.all([syncFinanceFromSupabase({ force: true }), syncSalesFromSupabase({ force: true })]);
  return { ok: true, cashMovementId: data.cash_movement_id, amount: Number(data.received_amount || 0) };
}
