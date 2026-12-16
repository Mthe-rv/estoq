import { routes } from "./data.js?v=estoq-app-cache-v2";
import { syncAuditLogsFromSupabase } from "./auditApi.js";
import { currentUser, logout, switchActiveCompany } from "./auth.js";
import { syncCompanySettingsFromSupabase } from "./companyApi.js";
import { syncCustomersFromSupabase } from "./customersApi.js";
import { icon } from "./icons.js";
import { syncFiscalFromSupabase } from "./fiscalApi.js";
import { syncStockMovementsFromSupabase } from "./inventoryApi.js";
import { syncProductsFromSupabase } from "./productsApi.js";
import { syncReportSnapshotFromSupabase } from "./reportsApi.js";
import { syncSuppliersFromSupabase } from "./suppliersApi.js";
import { renderAuth } from "./views/authViews.js";
import { renderCheckoutCanceled, renderCheckoutSuccess } from "./views/billingResultView.js";
import { renderCash } from "./views/cashView.js";
import { renderCustomers } from "./views/customersView.js?v=estoq-app-cache-v2";
import { renderDashboard } from "./views/dashboardView.js?v=estoq-app-cache-v5";
import { renderFiscal } from "./views/fiscalView.js";
import { renderInventory } from "./views/inventoryView.js?v=estoq-app-cache-v7";
import { renderReports } from "./views/reportsView.js?v=estoq-app-cache-v10";
import { renderProducts } from "./views/productsView.js?v=estoq-app-cache-v2";
import { renderSale } from "./views/saleView.js";
import { renderSettings } from "./views/settingsView.js?v=estoq-app-cache-v3";
import { renderSuppliers } from "./views/suppliersView.js?v=estoq-app-cache-v3";
import { renderSubscription } from "./views/subscriptionView.js";
import { loadState, updateState } from "./store.js";
import { applyTheme, canAccess, canWriteBySubscription, escapeHtml, hasPermission, hasPlanFeature, roleLabel, subscriptionBlockedMessage, toast } from "./utils.js";
import { syncFinanceFromSupabase, syncSalesFromSupabase } from "./salesApi.js";
import { syncTeamFromSupabase } from "./teamApi.js";

const viewMap = {
  "/dashboard": renderDashboard,
  "/products": renderProducts,
  "/sale": renderSale,
  "/inventory": renderInventory,
  "/cash": renderCash,
  "/fiscal": renderFiscal,
  "/reports": renderReports,
  "/suppliers": renderSuppliers,
  "/customers": renderCustomers,
  "/subscription": renderSubscription,
  "/sucesso": renderCheckoutSuccess,
  "/cancelado": renderCheckoutCanceled,
  "/settings": renderSettings,
};

const authRoutes = ["/login", "/register", "/check-email"];
const passwordResetRoute = "/reset-password";
const PENDING_CHECKOUT_SESSION_KEY = "estoq_pending_checkout_session";
const planAliases = {
  essencial: "starter",
  starter: "starter",
  basico: "starter",
  básico: "starter",
  profissional: "professional",
  professional: "professional",
  premium: "premium",
};

let shouldScrollPageToTop = false;
let mobileNavScrollLeft = 0;

export function navigate(path) {
  mobileNavScrollLeft = document.querySelector(".bottom-nav")?.scrollLeft || mobileNavScrollLeft;
  shouldScrollPageToTop = true;
  history.pushState({}, "", `${window.location.pathname}#${path}`);
  renderApp();
}

function rememberMobileNavScroll() {
  mobileNavScrollLeft = document.querySelector(".bottom-nav")?.scrollLeft || mobileNavScrollLeft;
}

function restoreMobileNavScroll() {
  const nav = document.querySelector(".bottom-nav");
  if (!nav || !mobileNavScrollLeft) return;
  nav.scrollLeft = mobileNavScrollLeft;
}

function restoreMobileNavScrollAfterRender() {
  restoreMobileNavScroll();
  requestAnimationFrame(() => {
    restoreMobileNavScroll();
    setTimeout(restoreMobileNavScroll, 60);
  });
}

function scrollActiveMobileNavIntoView() {
  const nav = document.querySelector(".bottom-nav");
  const activeLink = nav?.querySelector(".nav-link.active");
  if (!nav || !activeLink) return;

  const maxScrollLeft = nav.scrollWidth - nav.clientWidth;
  const centeredLeft = activeLink.offsetLeft - (nav.clientWidth - activeLink.clientWidth) / 2;
  nav.scrollLeft = Math.max(0, Math.min(centeredLeft, maxScrollLeft));
  mobileNavScrollLeft = nav.scrollLeft;
}

function scrollActiveMobileNavIntoViewAfterRender() {
  scrollActiveMobileNavIntoView();
  requestAnimationFrame(() => {
    scrollActiveMobileNavIntoView();
    setTimeout(scrollActiveMobileNavIntoView, 80);
    setTimeout(scrollActiveMobileNavIntoView, 220);
  });
}

function scrollPageToTopAfterRender() {
  if (!shouldScrollPageToTop) return;
  shouldScrollPageToTop = false;
  requestAnimationFrame(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  });
}

function currentPath() {
  const params = new URLSearchParams(window.location.search);
  if (params.get("mode") === "reset-password") return passwordResetRoute;
  return (location.hash.replace("#", "") || "/dashboard").split("?")[0];
}

function planFromCurrentHashParam(name) {
  const query = window.location.hash.split("?")[1] || "";
  const plan = new URLSearchParams(query).get(name) || "";
  return planAliases[plan.toLowerCase()] || "";
}

function hashParam(name) {
  const query = window.location.hash.split("?")[1] || "";
  return new URLSearchParams(query).get(name) || "";
}

function routeLink(route, active) {
  return `
    <button class="nav-link ${active ? "active" : ""}" data-route="${route.path}">
      ${icon(route.icon)}
      <span>${route.label}</span>
    </button>
  `;
}

function allowedRoutes(user) {
  return routes.filter((route) => {
    if (!canAccess(user?.role || "cashier", route.path)) return false;
    if (route.path === "/fiscal" && !hasPlanFeature(undefined, "fiscal")) return false;
    if (route.path === "/reports" && !hasPlanFeature(undefined, "reports")) return false;
    if (route.path === "/suppliers" && !hasPlanFeature(undefined, "suppliers")) return false;
    return true;
  });
}

function visibleNavRoutes(user) {
  return allowedRoutes(user)
    .filter((route) => !route.hiddenNav)
    .sort((a, b) => (a.order || 999) - (b.order || 999));
}

function mobileNavRoutes(user) {
  return visibleNavRoutes(user);
}

function appShell(user, path, content) {
  const state = loadState();
  const navRoutes = visibleNavRoutes(user);
  const bottomRoutes = mobileNavRoutes(user);
  const subscriptionWarning = !canWriteBySubscription(state) && hasPermission(user, "manageSubscription")
    ? `<div class="subscription-lock-banner">
        <strong>${subscriptionBlockedMessage(state)}</strong>
        <button class="button soft" type="button" data-route="/subscription">Ver assinatura</button>
      </div>`
    : "";
  const companies = state.companies || [];
  const companySwitcher =
    companies.length > 1
      ? `
        <label class="company-switcher">
          <span>Empresa</span>
          <select data-company-switch>
            ${companies
              .map(
                (company) =>
                  `<option value="${escapeHtml(company.id)}" ${company.id === state.settings.companyId ? "selected" : ""}>${escapeHtml(company.name)}</option>`
              )
              .join("")}
          </select>
        </label>
      `
      : "";
  const canOpenSettings = canAccess(user?.role, "/settings");
  const canManageSubscription = hasPermission(user, "manageSubscription");
  return `
    <div class="app-shell">
      <aside class="sidebar">
        <div class="brand">
          <img class="brand-logo brand-logo-icon" src="./assets/img/estoq-mark-ai.png" alt="ESTOQ" />
          <div>
          <strong>ESTOQ</strong>
            <span>${escapeHtml(user.company)}</span>
          </div>
        </div>
        <nav class="side-nav">
          ${navRoutes.map((route) => routeLink(route, route.path === path)).join("")}
        </nav>
        <button class="logout-button" data-logout>${icon("logout")} Sair</button>
      </aside>
      <div class="main-area">
        <header class="topbar">
          <div class="topbar-title">
            <button class="icon-button topbar-back" type="button" data-back title="Voltar">${icon("back", 18)}</button>
            <div>
            <span class="eyebrow">Gestão simples para vender melhor</span>
            <h1>${routes.find((route) => route.path === path)?.label || "ESTOQ"}</h1>
            </div>
          </div>
          <div class="topbar-actions">
            ${companySwitcher}
            <div class="profile-menu-wrap">
          <button class="profile-pill" type="button" data-profile-toggle>
            <span>${escapeHtml(user.name.split(" ").map((part) => part[0]).slice(0, 2).join(""))}</span>
            <div>
              <strong>${escapeHtml(user.name)}</strong>
              <small>${roleLabel(user.role)} · ${escapeHtml(user.company)}</small>
            </div>
          </button>
              <div class="profile-menu" data-profile-menu hidden>
                <button type="button" data-toggle-theme>${icon("settings", 16)} Modo ${state.settings.theme === "dark" ? "claro" : "escuro"}</button>
                ${
                  canOpenSettings
                    ? `
                      <button type="button" data-route="/settings">${icon("users", 16)} Configurações da conta</button>
                      <button type="button" data-route="/settings">${icon("settings", 16)} Preferências do sistema</button>
                      ${canManageSubscription ? `<button type="button" data-route="/subscription">${icon("receipt", 16)} Assinatura</button>` : ""}
                      <button type="button" data-route="/fiscal">${icon("receipt", 16)} Nota Fiscal em Breve</button>
                    `
                    : ""
                }
                <button type="button" data-profile-logout>${icon("logout", 16)} Sair</button>
              </div>
            </div>
          </div>
        </header>
        <main class="content">${subscriptionWarning}${content}</main>
      </div>
      <nav class="bottom-nav">
        ${bottomRoutes.map((route) => routeLink(route, route.path === path)).join("")}
      </nav>
    </div>
  `;
}

function wireShell() {
  const bottomNav = document.querySelector(".bottom-nav");
  bottomNav?.addEventListener("scroll", rememberMobileNavScroll, { passive: true });

  document.querySelectorAll("[data-route]").forEach((button) => {
    button.addEventListener("click", () => navigate(button.dataset.route));
  });

  document.querySelector("[data-logout]")?.addEventListener("click", async () => {
    await logout();
    navigate("/login");
  });

  document.querySelector("[data-profile-logout]")?.addEventListener("click", async () => {
    await logout();
    navigate("/login");
  });

  document.querySelector("[data-back]")?.addEventListener("click", () => {
    if (history.length > 1) {
      history.back();
    } else {
      navigate("/dashboard");
    }
  });

  const profileToggle = document.querySelector("[data-profile-toggle]");
  const profileMenu = document.querySelector("[data-profile-menu]");
  profileToggle?.addEventListener("click", (event) => {
    event.stopPropagation();
    if (profileMenu) profileMenu.hidden = !profileMenu.hidden;
  });
  profileMenu?.addEventListener("click", (event) => event.stopPropagation());
  document.addEventListener("click", () => {
    if (profileMenu) profileMenu.hidden = true;
  });

  document.querySelector("[data-toggle-theme]")?.addEventListener("click", () => {
    let nextTheme = "light";
    updateState((state) => {
      nextTheme = state.settings.theme === "dark" ? "light" : "dark";
      state.settings.theme = nextTheme;
    });
    applyTheme(nextTheme);
    toast("Tema atualizado.");
  });

  document.querySelector("[data-company-switch]")?.addEventListener("change", async (event) => {
    const select = event.currentTarget;
    select.disabled = true;
    const result = await switchActiveCompany(select.value);
    select.disabled = false;

    if (!result.ok) {
      toast(result.message, "danger");
      window.dispatchEvent(new CustomEvent("state:changed"));
      return;
    }

    toast("Empresa alterada.");
    window.dispatchEvent(new CustomEvent("state:changed"));
  });
}

let renderRequest = 0;
let backgroundSyncKey = "";
let backgroundSyncPromise = null;
let deferredRenderWhileTyping = false;

function shouldPreserveFocusedInput() {
  const active = document.activeElement;
  return Boolean(active?.matches?.("[data-preserve-focus='inventory-search']"));
}

function renderAppAfterTyping() {
  if (!deferredRenderWhileTyping) return;
  deferredRenderWhileTyping = false;
  renderApp();
}

function renderAppUnlessTyping() {
  if (!shouldPreserveFocusedInput()) {
    renderApp();
    return;
  }

  deferredRenderWhileTyping = true;
  document.activeElement.addEventListener("blur", renderAppAfterTyping, { once: true });
}

function syncDataInBackground(user) {
  const companyId = user?.companyId;
  if (!companyId) return;
  const syncKey = `${companyId}:${user.id}`;
  if (backgroundSyncKey === syncKey) return;
  if (backgroundSyncPromise) {
    backgroundSyncPromise.finally(() => {
      if (backgroundSyncKey !== syncKey) syncDataInBackground(user);
    });
    return;
  }
  const forceSync = backgroundSyncKey !== syncKey;
  backgroundSyncKey = syncKey;

  backgroundSyncPromise = Promise.all([
    syncCompanySettingsFromSupabase(),
    syncProductsFromSupabase({ force: forceSync }),
    syncCustomersFromSupabase({ force: forceSync }),
    syncStockMovementsFromSupabase({ force: forceSync }),
    syncSalesFromSupabase({ force: forceSync }),
    syncFinanceFromSupabase({ force: forceSync }),
    syncTeamFromSupabase({ force: forceSync }),
    syncFiscalFromSupabase({ force: forceSync }),
    syncReportSnapshotFromSupabase({ period: "month", force: forceSync }),
    syncSuppliersFromSupabase({ force: forceSync }),
    syncAuditLogsFromSupabase({ force: forceSync }),
  ])
    .then((results) => {
      const failed = results.find((result) => result && result.ok === false);
      if (!failed) {
        window.dispatchEvent(new CustomEvent("state:changed"));
      } else {
        console.warn("Sincronização incompleta.", failed.message);
      }
    })
    .catch((error) => {
      console.warn("Não foi possível sincronizar dados iniciais.", error);
    })
    .finally(() => {
      backgroundSyncPromise = null;
    });
}

export async function renderApp() {
  const request = ++renderRequest;
  const app = document.getElementById("app");
  let path = currentPath();
  applyTheme();

  const user = await currentUser();
  if (request !== renderRequest) return;

  const publicRoutes = [...authRoutes, passwordResetRoute];

  if (!user && !publicRoutes.includes(path)) {
    const checkoutPlan = planFromCurrentHashParam("checkout");

    path = "/login";
    history.replaceState(
      {},
      "",
      `${window.location.pathname}#/login${checkoutPlan ? `?plan=${checkoutPlan}` : ""}`
    );
  }

  if (user && authRoutes.includes(path)) {
    const selectedPlan = planFromCurrentHashParam("plan");
    path = selectedPlan ? "/subscription" : "/dashboard";
    history.replaceState(
      {},
      "",
      selectedPlan ? `${window.location.pathname}#/subscription?checkout=${selectedPlan}` : `${window.location.pathname}#/dashboard`
    );
  }

  if (user && !publicRoutes.includes(path) && !canAccess(user.role, path)) {
    path = "/dashboard";
    history.replaceState({}, "", "#/dashboard");
  }

  const lockedByPlan =
    (path === "/fiscal" && !hasPlanFeature(undefined, "fiscal")) ||
    (path === "/reports" && !hasPlanFeature(undefined, "reports")) ||
    (path === "/suppliers" && !hasPlanFeature(undefined, "suppliers"));

  if (user && lockedByPlan) {
    path = user.role === "owner" ? "/settings" : "/dashboard";
    history.replaceState({}, "", `#${path}`);
  }

  if (publicRoutes.includes(path)) {
    app.innerHTML = renderAuth(path);
    return;
  }

  const view = viewMap[path] || renderDashboard;
  let content = "";
  try {
    content = view();
  } catch (error) {
    console.error("Nao foi possivel renderizar a tela.", error);
    content = `
      <section class="page-section">
        <div class="auth-alert danger">
          Nao foi possivel carregar esta tela. Atualize a pagina e tente novamente.
        </div>
      </section>
    `;
  }
  app.innerHTML = appShell(user, path, content);
  wireShell();
  restoreMobileNavScrollAfterRender();
  scrollActiveMobileNavIntoViewAfterRender();
  scrollPageToTopAfterRender();
  syncDataInBackground(user);
}

window.addEventListener("popstate", () => {
  shouldScrollPageToTop = true;
  renderApp();
});
window.addEventListener("state:changed", renderAppUnlessTyping);
window.addEventListener("auth:changed", renderApp);
