import { currentUser } from "./auth.js";

// Configure com os links de checkout da SUA conta na plataforma de pagamento.
const WIVEN_CHECKOUT_URLS = Object.freeze({
  starter: "https://SEU-CHECKOUT/starter",
  professional: "https://SEU-CHECKOUT/professional",
  premium: "https://SEU-CHECKOUT/premium",
});

export async function startCheckout(plan) {
  await currentUser();
  const checkoutUrl = WIVEN_CHECKOUT_URLS[String(plan || "").trim().toLowerCase()];
  if (!checkoutUrl) return { ok: false, message: "Plano de pagamento nao encontrado." };

  window.location.href = checkoutUrl;
  return { ok: true };
}
