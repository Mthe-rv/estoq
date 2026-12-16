function normalizeBaseUrl(value) {
  return String(value || "").trim().replace(/\/+$/, "");
}

function currentAppBaseUrl() {
  return normalizeBaseUrl(`${window.location.origin}${window.location.pathname.replace(/\/[^/]*$/, "")}`);
}

export const runtimeConfig = {
  landingUrl: normalizeBaseUrl(window.ESTOQ_CONFIG?.LANDING_URL),
  appUrl: normalizeBaseUrl(window.ESTOQ_CONFIG?.APP_URL) || currentAppBaseUrl(),
  supabaseSiteUrl: normalizeBaseUrl(window.ESTOQ_CONFIG?.SUPABASE_SITE_URL),
};

export function appRouteUrl(route = "") {
  const cleanRoute = String(route || "").replace(/^#?\/?/, "");
  return `${runtimeConfig.appUrl}/#/${cleanRoute}`;
}

export function appResetPasswordUrl() {
  return `${runtimeConfig.appUrl}/?mode=reset-password`;
}
