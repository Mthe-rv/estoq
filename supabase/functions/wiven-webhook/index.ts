import { createClient } from "npm:@supabase/supabase-js@2";
import { jsonResponse } from "../_shared/cors.ts";
import { env, requiredEnv, supabaseAdminKey } from "../_shared/env.ts";
import { logEvent } from "../_shared/logger.ts";

type WivenPayload = {
  event?: string;
  token?: string;
  offerCode?: string | null;
  checkoutSessionGuid?: string | null;
  checkoutSessionUpdatedAt?: string | null;
  client?: { id?: string | null; name?: string | null; email?: string | null } | null;
  transaction?: { id?: string | null; status?: string | null } | null;
  subscription?: {
    id?: string | null;
    identifier?: string | null;
    cycle?: number | null;
    startAt?: string | null;
    status?: string | null;
  } | null;
};

const supabaseAdmin = createClient(requiredEnv("SUPABASE_URL"), supabaseAdminKey(), {
  auth: { autoRefreshToken: false, persistSession: false },
});

const normalized = (value?: string | null) => String(value || "").trim();
const normalizedEmail = (value?: string | null) => normalized(value).toLowerCase();

async function secureEqual(left: string, right: string) {
  const encoder = new TextEncoder();
  const [leftHash, rightHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(left)),
    crypto.subtle.digest("SHA-256", encoder.encode(right)),
  ]);
  const leftBytes = new Uint8Array(leftHash);
  const rightBytes = new Uint8Array(rightHash);
  let difference = leftBytes.length ^ rightBytes.length;
  for (let index = 0; index < leftBytes.length; index += 1) difference |= leftBytes[index] ^ rightBytes[index];
  return difference === 0;
}

function planForOfferCode(offerCode?: string | null) {
  const code = normalized(offerCode).toUpperCase();
  const offers = {
    starter: normalized(env("WIVEN_OFFER_STARTER") || "OFERTA_STARTER").toUpperCase(),
    professional: normalized(env("WIVEN_OFFER_PROFESSIONAL") || "OFERTA_PROFISSIONAL").toUpperCase(),
    premium: normalized(env("WIVEN_OFFER_PREMIUM") || "OFERTA_PREMIUM").toUpperCase(),
  };
  return Object.entries(offers).find(([, value]) => value === code)?.[0] || "";
}

function safeTimestamp(value?: string | null) {
  const timestamp = Date.parse(normalized(value));
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function eventKey(payload: WivenPayload) {
  const resourceId = normalized(payload.transaction?.id) || normalized(payload.checkoutSessionGuid) ||
    normalized(payload.subscription?.id) || normalized(payload.subscription?.identifier) || normalized(payload.client?.id) || "unknown";
  return `wiven:${normalized(payload.event)}:${resourceId}:${payload.subscription?.cycle ?? ""}:${normalized(payload.checkoutSessionUpdatedAt)}`;
}

async function findCompanyId(payload: WivenPayload) {
  const subscriptionId = normalized(payload.subscription?.id);
  if (subscriptionId) {
    const { data } = await supabaseAdmin.from("companies").select("id").eq("wiven_subscription_id", subscriptionId).limit(1).maybeSingle();
    if (data?.id) return data.id as string;
  }
  const transactionId = normalized(payload.transaction?.id);
  if (transactionId) {
    const { data } = await supabaseAdmin.from("companies").select("id").eq("wiven_transaction_id", transactionId).limit(1).maybeSingle();
    if (data?.id) return data.id as string;
  }
  const email = normalizedEmail(payload.client?.email);
  if (!email) return "";
  const { data } = await supabaseAdmin.from("company_users").select("company_id").ilike("email", email)
    .eq("role", "owner").eq("active", true).limit(1).maybeSingle();
  return (data?.company_id as string) || "";
}

async function savePending(payload: WivenPayload, plan: string, status: string) {
  const email = normalizedEmail(payload.client?.email);
  if (!email) return;
  const subscriptionId = normalized(payload.subscription?.id) || null;
  const transactionId = normalized(payload.transaction?.id) || null;
  const pending = {
    customer_email: email,
    customer_name: normalized(payload.client?.name) || null,
    offer_code: normalized(payload.offerCode) || null,
    plan: plan || null,
    subscription_id: subscriptionId,
    subscription_status: status || null,
    checkout_session_id: normalized(payload.checkoutSessionGuid) || null,
    transaction_id: transactionId,
    payload,
    updated_at: new Date().toISOString(),
  };
  let existingId = "";
  if (subscriptionId) {
    const { data } = await supabaseAdmin.from("wiven_pending_subscriptions").select("id").eq("subscription_id", subscriptionId).maybeSingle();
    existingId = data?.id || "";
  }
  if (!existingId && transactionId) {
    const { data } = await supabaseAdmin.from("wiven_pending_subscriptions").select("id").eq("transaction_id", transactionId).maybeSingle();
    existingId = data?.id || "";
  }
  const query = existingId
    ? supabaseAdmin.from("wiven_pending_subscriptions").update(pending).eq("id", existingId)
    : supabaseAdmin.from("wiven_pending_subscriptions").insert(pending);
  const { error } = await query;
  if (error?.code !== "23505" && error) throw error;
}

async function updateCompany(companyId: string, payload: WivenPayload, plan: string, status?: string) {
  const companyUpdate: Record<string, unknown> = {
    payment_provider: "wiven",
    wiven_offer_code: normalized(payload.offerCode) || null,
    wiven_subscription_id: normalized(payload.subscription?.id) || null,
    wiven_subscription_status: normalized(payload.subscription?.status) || null,
    wiven_checkout_session_id: normalized(payload.checkoutSessionGuid) || null,
    wiven_transaction_id: normalized(payload.transaction?.id) || null,
    wiven_subscription_started_at: safeTimestamp(payload.subscription?.startAt),
    updated_at: new Date().toISOString(),
  };
  if (plan) companyUpdate.plan = plan;
  if (status) companyUpdate.subscription_status = status;
  const { error } = await supabaseAdmin.from("companies").update(companyUpdate).eq("id", companyId);
  if (error) throw error;
}

async function recordEvent(payload: WivenPayload, companyId?: string) {
  const { error } = await supabaseAdmin.from("wiven_webhook_events").insert({
    event_key: eventKey(payload), company_id: companyId || null, event_type: normalized(payload.event), payload,
  });
  if (error?.code === "23505") return false;
  if (error) throw error;
  return true;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return jsonResponse({ error: "Metodo nao permitido." }, 405);
  try {
    const payload = (await request.json()) as WivenPayload;
    if (!payload.token || !(await secureEqual(payload.token, requiredEnv("WIVEN_WEBHOOK_TOKEN")))) {
      logEvent("warn", "wiven_webhook_invalid_token");
      return jsonResponse({ error: "Token de webhook invalido." }, 401);
    }
    const event = normalized(payload.event);
    if (!event) return jsonResponse({ error: "Evento ausente." }, 400);
    const plan = planForOfferCode(payload.offerCode);
    const subscriptionStatus = normalized(payload.subscription?.status).toUpperCase();
    let companyId = await findCompanyId(payload);
    if (event === "TRANSACTION_CREATED" || event === "TRANSACTION_PAID") {
      await savePending(payload, plan, subscriptionStatus || (event === "TRANSACTION_PAID" ? "ACTIVE" : "INACTIVE"));
      companyId ||= await findCompanyId(payload);
    }
    if (event === "TRANSACTION_PAID") {
      if (!plan) return jsonResponse({ error: "Oferta Wiven nao mapeada." }, 422);
      if (companyId) await updateCompany(companyId, payload, plan, "active");
    } else if (event === "TRANSACTION_REFUNDED" || event === "TRANSACTION_CHARGED_BACK") {
      if (companyId) await updateCompany(companyId, payload, plan, "blocked");
    } else if (event === "TRANSACTION_CANCELED" && subscriptionStatus === "CANCELED") {
      if (companyId) await updateCompany(companyId, payload, plan, "canceled");
    }
    const inserted = await recordEvent(payload, companyId);
    logEvent("info", "wiven_webhook_processed", { event, companyId: companyId || null, duplicate: !inserted });
    return jsonResponse({ received: true, duplicate: !inserted });
  } catch (error) {
    logEvent("error", "wiven_webhook_handler_failed", { error });
    return jsonResponse({ error: error instanceof Error ? error.message : "Erro ao processar webhook." }, 500);
  }
});
