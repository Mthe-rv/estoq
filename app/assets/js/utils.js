export function currentSettings() {
  try {
    return JSON.parse(localStorage.getItem("controle_facil_state") || "{}").settings || {};
  } catch {
    return {};
  }
}

const THEME_KEY = "estoq_theme_preference";

export function savedThemePreference() {
  const theme = localStorage.getItem(THEME_KEY);
  return ["light", "dark"].includes(theme) ? theme : "";
}

export function saveThemePreference(theme) {
  const nextTheme = theme === "dark" ? "dark" : "light";
  localStorage.setItem(THEME_KEY, nextTheme);
  try {
    const state = JSON.parse(localStorage.getItem("controle_facil_state") || "{}");
    state.settings = { ...(state.settings || {}), theme: nextTheme };
    localStorage.setItem("controle_facil_state", JSON.stringify(state));
  } catch {
    // Se o estado local estiver corrompido, mantém ao menos a preferência simples.
  }
  return nextTheme;
}

export function currentCurrency() {
  return currentSettings().currency || "BRL";
}

export const money = (value, currency = currentCurrency()) =>
  new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency,
  }).format(Number(value || 0));

export const hiddenMoney = () => "••••••";

export function displayMoney(value, hidden = false) {
  return hidden ? hiddenMoney() : money(value);
}

export function parseMoneyInput(value) {
  const raw = String(value || "").trim();
  if (!raw) return 0;
  const clean = raw.replace(/[^\d,.-]/g, "");
  const hasComma = clean.includes(",");
  const dotDecimal = !hasComma && /\.\d{1,2}$/.test(clean);
  const normalized = hasComma
    ? clean.replace(/\./g, "").replace(",", ".")
    : dotDecimal
      ? clean
      : clean.replace(/\./g, "");
  return Number(normalized || 0);
}

export function moneyInputValue(value) {
  return money(value).replace(/\s/g, " ");
}

export const shortDate = (value) =>
  new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));

export function localDateKey(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export const todayKey = () => localDateKey();

export const isToday = (value) => localDateKey(value) === todayKey();

export function inPeriod(value, period) {
  const date = new Date(value);
  const now = new Date();
  if (period === "day") return localDateKey(date) === localDateKey(now);
  if (period === "month") return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
  if (period === "year") return date.getFullYear() === now.getFullYear();
  if (period === "week") {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(now.getDate() - now.getDay());
    const end = new Date(start);
    end.setDate(start.getDate() + 7);
    return date >= start && date < end;
  }
  return true;
}

export function applyTheme(theme = savedThemePreference() || currentSettings().theme || "light") {
  const nextTheme = saveThemePreference(theme);
  document.documentElement.dataset.theme = nextTheme;
  return nextTheme;
}

export const normalize = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export const onlyDigits = (value) => String(value || "").replace(/\D/g, "");

export function formatPhone(value) {
  const digits = onlyDigits(value).slice(0, 11);
  if (digits.length <= 10) {
    return digits
      .replace(/^(\d{2})(\d)/, "($1) $2")
      .replace(/(\d{4})(\d)/, "$1-$2");
  }
  return digits
    .replace(/^(\d{2})(\d)/, "($1) $2")
    .replace(/(\d{5})(\d)/, "$1-$2");
}

export function formatCpf(value) {
  return onlyDigits(value)
    .slice(0, 11)
    .replace(/^(\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1-$2");
}

export function formatCnpj(value) {
  return onlyDigits(value)
    .slice(0, 14)
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2")
    .replace(/(\d{4})(\d)/, "$1-$2");
}

export function formatCpfCnpj(value) {
  return onlyDigits(value).length > 11 ? formatCnpj(value) : formatCpf(value);
}

export function formatCep(value) {
  return onlyDigits(value).slice(0, 8).replace(/^(\d{5})(\d)/, "$1-$2");
}

export const byDateDesc = (a, b) => new Date(b.date) - new Date(a.date);

export const planRules = {
  starter: {
    label: "Essencial",
    price: 99.9,
    tagline: "Para começar",
    maxUsers: 2,
    maxProducts: 150,
    maxCompanies: 1,
    features: {
      reports: false,
      suppliers: false,
      receivables: false,
      team: true,
      multiCompany: false,
      importExport: false,
      advancedCash: false,
      fiscal: false,
    },
  },
  professional: {
    label: "Profissional",
    price: 129.9,
    tagline: "Mais escolhido",
    maxUsers: 5,
    maxProducts: 300,
    maxCompanies: 1,
    features: {
      reports: true,
      suppliers: true,
      receivables: true,
      team: true,
      multiCompany: false,
      importExport: true,
      advancedCash: true,
      fiscal: true,
    },
  },
  premium: {
    label: "Premium",
    price: 159.9,
    tagline: "Controle completo",
    maxUsers: Infinity,
    maxProducts: Infinity,
    maxCompanies: Infinity,
    features: {
      reports: true,
      suppliers: true,
      receivables: true,
      team: true,
      multiCompany: true,
      importExport: true,
      advancedCash: true,
      audit: true,
      prioritySupport: true,
      fiscal: true,
    },
  },
};

export function currentPlan(stateOrSettings = currentSettings()) {
  const source = stateOrSettings || currentSettings();
  const settings = source.settings || source;
  return planRules[settings.plan] ? settings.plan : "professional";
}

export function trialEndsAt(stateOrSettings = currentSettings()) {
  const source = stateOrSettings || currentSettings();
  const settings = source.settings || source;
  if (settings.trialEndsAt) return new Date(settings.trialEndsAt);
  const createdAt = new Date(settings.companyCreatedAt || Date.now());
  return new Date(createdAt.getTime() + 15 * 24 * 60 * 60 * 1000);
}

export function trialDaysLeft(stateOrSettings = currentSettings()) {
  return Math.max(0, Math.ceil((trialEndsAt(stateOrSettings) - new Date()) / (24 * 60 * 60 * 1000)));
}

export function isTrialActive(stateOrSettings = currentSettings()) {
  const source = stateOrSettings || currentSettings();
  const settings = source.settings || source;
  if (settings.demoAccess) return true;
  return settings.subscriptionStatus === "trial" && trialDaysLeft(settings) > 0;
}

export function currentAccessPlan(stateOrSettings = currentSettings()) {
  const source = stateOrSettings || currentSettings();
  const settings = source.settings || source;
  if (settings.demoAccess) return "premium";
  return isTrialActive(settings) ? "premium" : currentPlan(settings);
}

export function planLabel(plan) {
  return planRules[plan]?.label || planRules.professional.label;
}

export function planPrice(plan) {
  return planRules[plan]?.price || planRules.professional.price;
}

export function hasPlanFeature(stateOrSettings, feature) {
  return Boolean(planRules[currentAccessPlan(stateOrSettings)]?.features?.[feature]);
}

export function planLimit(stateOrSettings, limit) {
  return planRules[currentAccessPlan(stateOrSettings)]?.[limit] || 0;
}

export function planLimitText(stateOrSettings, limit) {
  const value = planLimit(stateOrSettings, limit);
  return value === Infinity ? "ilimitado" : String(value);
}

export function planUsageText(current, stateOrSettings, limit) {
  return `${current}/${planLimitText(stateOrSettings, limit)}`;
}

export function isPlanLimitReached(stateOrSettings, limit, current) {
  const value = planLimit(stateOrSettings, limit);
  return value !== Infinity && Number(current || 0) >= value;
}

export function planUpgradeMessage(featureLabel) {
  return `${featureLabel} está disponível em um plano superior.`;
}

export function daysUntilDate(value) {
  if (!value) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${value}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  return Math.ceil((target - today) / (24 * 60 * 60 * 1000));
}

export function productValidity(product) {
  const days = daysUntilDate(product?.expirationDate);
  if (days === null) return { days: null, label: "Sem validade", tone: "neutral" };
  if (days < 0) return { days, label: "Produto vencido", tone: "danger" };
  if (days === 0) return { days, label: "Vence hoje", tone: "danger" };
  if (days <= 7) return { days, label: `Vence em ${days} dia(s)`, tone: "danger" };
  if (days <= 30) return { days, label: `Vence em ${days} dia(s)`, tone: "warning" };
  return { days, label: `Vence em ${days} dia(s)`, tone: "success" };
}

export function productDiscountPercent(product) {
  const discount = Number(product?.expiryDiscountPercent || 0);
  const normalizedDiscount = Math.min(100, Math.max(0, discount));
  if (!normalizedDiscount) return 0;

  const days = daysUntilDate(product?.expirationDate);
  if (days === null) return 0;

  const daysBefore = Number(product?.expiryDiscountDaysBefore ?? 30);
  const threshold = Math.min(3650, Math.max(0, Number.isFinite(daysBefore) ? daysBefore : 30));
  return days <= threshold ? normalizedDiscount : 0;
}

export function effectiveProductPrice(product) {
  const price = Number(product?.price || 0);
  const discount = productDiscountPercent(product);
  if (!discount) return price;
  return Math.max(0, Math.round(price * (1 - discount / 100) * 100) / 100);
}

export function subscriptionStatus(stateOrSettings = currentSettings()) {
  const source = stateOrSettings || currentSettings();
  const settings = source.settings || source;
  if (settings.demoAccess) return "active";
  return settings.subscriptionStatus || "trial";
}

export function canWriteBySubscription(stateOrSettings = currentSettings()) {
  return !["blocked", "canceled", "past_due"].includes(subscriptionStatus(stateOrSettings));
}

export function subscriptionBlockedMessage(stateOrSettings = currentSettings()) {
  const status = subscriptionStatus(stateOrSettings);
  if (status === "blocked") return "Assinatura bloqueada. Consulte Minha assinatura para regularizar.";
  if (status === "canceled") return "Assinatura cancelada. Consulte Minha assinatura para reativar.";
  if (status === "past_due") return "Pagamento pendente. Consulte Minha assinatura para regularizar.";
  return "";
}

export function roleLabel(role) {
  return { owner: "Proprietário", manager: "Gerente", cashier: "Caixa", seller_cashier: "Vendedor/Caixa", seller: "Vendedor" }[role] || "Usuário";
}

const routePermissions = {
  owner: ["/dashboard", "/products", "/sale", "/inventory", "/cash", "/fiscal", "/reports", "/suppliers", "/customers", "/subscription", "/sucesso", "/cancelado", "/settings"],
  manager: ["/dashboard", "/products", "/sale", "/inventory", "/cash", "/fiscal", "/reports", "/suppliers", "/customers", "/settings"],
  cashier: ["/dashboard", "/products", "/sale", "/cash", "/customers"],
  seller_cashier: ["/dashboard", "/products", "/sale", "/cash", "/customers"],
  seller: ["/dashboard", "/products", "/customers"],
};

const actionPermissions = {
  viewFinancialValues: ["owner", "manager"],
  manageCompanySettings: ["owner"],
  manageTeam: ["owner", "manager"],
  manageSubscription: ["owner"],
  createCompany: ["owner"],
  manageProducts: ["owner", "manager"],
  importExportProducts: ["owner", "manager"],
  manageStock: ["owner", "manager"],
  manageCash: ["owner", "manager", "cashier", "seller_cashier"],
  manageSuppliers: ["owner", "manager"],
  manageFiscal: ["owner", "manager"],
  viewReports: ["owner", "manager"],
  reverseSale: ["owner", "manager"],
  createSale: ["owner", "manager", "cashier", "seller_cashier"],
  chooseSaleSeller: ["owner", "manager"],
  manageCustomers: ["owner", "manager", "cashier", "seller_cashier", "seller"],
};

export function hasPermission(userOrRole, action) {
  const role = typeof userOrRole === "string" ? userOrRole : userOrRole?.role || "cashier";
  return Boolean(actionPermissions[action]?.includes(role));
}

export function canAccess(role, path) {
  return (routePermissions[role] || routePermissions.cashier).includes(path);
}

export function canManageTeam(user) {
  return hasPermission(user, "manageTeam");
}

export function addAudit(state, action, detail, tone = "info") {
  const user = state.users?.find((item) => item.id === state.session);
  state.auditLogs = state.auditLogs || [];
  state.auditLogs.unshift({
    id: `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    date: new Date().toISOString(),
    userId: user?.id || "local",
    userName: user?.name || "Usuário local",
    role: user?.role || "owner",
    action,
    detail,
    tone,
  });
}

export function toast(message, tone = "success") {
  const existing = document.querySelector(".toast");
  if (existing) existing.remove();

  const el = document.createElement("div");
  el.className = `toast ${tone}`;
  el.textContent = message;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add("show"));
  setTimeout(() => {
    el.classList.remove("show");
    setTimeout(() => el.remove(), 250);
  }, 2600);
}

export function bindTouchAction(element, handler) {
  if (!element) return;

  let lastRun = 0;
  let handledTouch = false;
  const run = (event) => {
    const now = Date.now();
    if (now - lastRun < 650) return;
    lastRun = now;

    if (event.cancelable) event.preventDefault();
    handler(event);
  };

  element.addEventListener("click", (event) => {
    if (handledTouch) return;
    run(event);
  });
  element.addEventListener("touchend", (event) => {
    handledTouch = true;
    run(event);
    setTimeout(() => {
      handledTouch = false;
    }, 700);
  }, { passive: false });
  element.addEventListener("pointerup", (event) => {
    if (event.pointerType === "mouse" || handledTouch) return;
    run(event);
  });
}

export function formData(form) {
  return Object.fromEntries(new FormData(form).entries());
}

export function productName(state, productId) {
  return escapeHtml(state.products.find((product) => product.id === productId)?.name || "Produto removido");
}

export function customerName(state, customerId) {
  if (!customerId || customerId === "walkin") return "Cliente avulso";
  return escapeHtml(state.customers.find((customer) => customer.id === customerId)?.name || "Cliente removido");
}
