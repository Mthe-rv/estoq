export type BillingPlan = "starter" | "professional" | "premium";

export function normalizePlan(plan?: string | null): BillingPlan {
  const value = String(plan || "").trim().toLowerCase();
  if (value === "starter" || value === "essencial" || value === "basico" || value === "básico") return "starter";
  if (value === "premium") return "premium";
  if (value === "professional" || value === "profissional") return "professional";
  return "professional";
}

export function env(name: string, fallbackNames: string[] = []) {
  const names = [name, ...fallbackNames];
  for (const key of names) {
    const value = Deno.env.get(key);
    if (value) return value;
  }
  return "";
}

export function requiredEnv(name: string, fallbackNames: string[] = []) {
  const value = env(name, fallbackNames);
  if (!value) throw new Error(`Variável de ambiente ausente: ${name}`);
  return value;
}

export function supabaseAdminKey() {
  const direct = env("SUPABASE_SERVICE_ROLE_KEY", ["SUPABASE_SECRET_KEY", "SERVICE_ROLE_KEY"]);
  if (direct) return direct;

  const secretsJson = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (secretsJson) {
    const keys = JSON.parse(secretsJson);
    if (keys?.default) return keys.default;
    if (keys?.service_role) return keys.service_role;
    if (keys?.secret) return keys.secret;
    const firstSecret = Object.values(keys).find((value) => typeof value === "string");
    if (typeof firstSecret === "string") return firstSecret;
  }

  throw new Error("Chave secreta do Supabase ausente para operação administrativa.");
}

export function supabasePublishableKey() {
  const direct = env("SUPABASE_PUBLISHABLE_KEY", ["SUPABASE_ANON_KEY"]);
  if (direct) return direct;

  const keysJson = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  if (keysJson) {
    const keys = JSON.parse(keysJson);
    if (keys?.default) return keys.default;
  }

  throw new Error("Chave pública do Supabase ausente para validar a sessão.");
}

export function siteUrl(request: Request) {
  const configured = env("LANDING_URL", ["SITE_URL", "PUBLIC_SITE_URL", "SUPABASE_SITE_URL"]);
  const origin = request.headers.get("origin");
  return (configured || origin || "").replace(/\/$/, "");
}

export function appUrl(request: Request) {
  const configured = env("APP_URL", ["SUPABASE_SITE_URL"]);
  const origin = request.headers.get("origin");
  return (configured || origin || siteUrl(request)).replace(/\/$/, "");
}
