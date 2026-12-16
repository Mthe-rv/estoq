import { seedData } from "./data.js";

const KEY = "controle_facil_state";
const SAFE_SETTINGS_KEYS = [
  "companyId",
  "plan",
  "subscriptionStatus",
  "trialEndsAt",
  "demoAccess",
  "currency",
  "theme",
  "hideValues",
  "companyCreatedAt",
  "onboardingDismissed",
];
const EMPTY_COMPANY_DATA = {
  products: [],
  customers: [],
  sales: [],
  stockMovements: [],
  cashMovements: [],
  suppliers: [],
  purchases: [],
  auditLogs: [],
  cashClosings: [],
  accountsReceivable: [],
  fiscalInvoices: [],
  reportSnapshot: null,
  planFeedbacks: [],
};

let memoryState = null;

const clone = (value) => JSON.parse(JSON.stringify(value));

function stateForStorage(state) {
  const settings = SAFE_SETTINGS_KEYS.reduce((safeSettings, key) => {
    if (state.settings?.[key] !== undefined) safeSettings[key] = state.settings[key];
    return safeSettings;
  }, {});

  return migrateState({
    ...clone(seedData),
    settings,
    companies: [],
    users: [],
    fiscalSettings: clone(seedData.fiscalSettings),
    ...EMPTY_COMPANY_DATA,
  });
}

function persistState(state) {
  localStorage.setItem(KEY, JSON.stringify(stateForStorage(state)));
}

function migrateState(state) {
  state.settings = {
    ...seedData.settings,
    ...(state.settings || {}),
  };
  state.settings.companyId = state.settings.companyId || "cmp_local";
  state.settings.plan = state.settings.plan || "professional";
  state.settings.subscriptionStatus = state.settings.subscriptionStatus || "trial";
  state.settings.demoAccess = Boolean(state.settings.demoAccess);
  state.settings.paymentProvider = state.settings.paymentProvider || "";
  state.settings.wivenOfferCode = state.settings.wivenOfferCode || "";
  state.settings.wivenSubscriptionId = state.settings.wivenSubscriptionId || "";
  state.settings.wivenSubscriptionStatus = state.settings.wivenSubscriptionStatus || "";
  state.settings.wivenCheckoutSessionId = state.settings.wivenCheckoutSessionId || "";
  state.settings.wivenTransactionId = state.settings.wivenTransactionId || "";
  state.settings.wivenSubscriptionStartedAt = state.settings.wivenSubscriptionStartedAt || "";
  state.settings.companyDocumentType = state.settings.companyDocumentType || "";
  state.settings.companyDocument = state.settings.companyDocument || "";
  state.settings.companyCode = state.settings.companyCode || "";
  state.settings.companyCreatedAt = state.settings.companyCreatedAt || new Date().toISOString();
  state.settings.onboardingDismissed = Boolean(state.settings.onboardingDismissed);
  state.settings.hideValues = Boolean(state.settings.hideValues);
  state.companies = state.companies || [];

  state.customers = (state.customers || []).map((customer) => ({
    ...customer,
    documentType: customer.documentType || (customer.document ? "cpf" : "nao_informado"),
    document: customer.document || "",
    email: customer.email || "",
    address: customer.address || "",
    street: customer.street || "",
    number: customer.number || "",
    district: customer.district || "",
    complement: customer.complement || "",
    zipCode: customer.zipCode || "",
  }));

  state.products = state.products || [];
  state.products = state.products.map((product) => ({
    ...product,
    sku: product.sku || "",
    unit: product.unit || "un",
    active: product.active !== false,
    ncm: product.ncm || "",
    cfop: product.cfop || "",
    supplierId: product.supplierId || "",
    expirationDate: product.expirationDate || "",
    expiryDiscountPercent: Number(product.expiryDiscountPercent || 0),
    expiryDiscountDaysBefore: Math.min(3650, Math.max(0, Number(product.expiryDiscountDaysBefore ?? 30))),
  }));
  state.sales = state.sales || [];
  state.sales = state.sales.map((sale) => ({
    ...sale,
    status: sale.status || "paid",
  }));
  state.stockMovements = state.stockMovements || [];
  state.cashMovements = state.cashMovements || [];
  state.suppliers = (state.suppliers || []).map((supplier) => ({
    ...supplier,
    email: supplier.email || supplier.contact || "",
    address: supplier.address || "",
    street: supplier.street || "",
    number: supplier.number || "",
    district: supplier.district || "",
    complement: supplier.complement || "",
  }));
  state.purchases = state.purchases || [];
  state.auditLogs = state.auditLogs || [];
  state.cashClosings = state.cashClosings || [];
  state.accountsReceivable = state.accountsReceivable || [];
  state.users = (state.users || seedData.users).map((user) => ({
    ...user,
    companyId: user.companyId || state.settings.companyId,
    role: user.role === "operator" ? "cashier" : user.role || "owner",
    username: user.username || "",
    loginType: user.loginType || "email",
    commissionRate: Number(user.commissionRate || 0),
    active: user.active !== false,
  }));
  state.teamInvites = state.teamInvites || [];
  state.fiscalSettings = {
    ...seedData.fiscalSettings,
    ...(state.fiscalSettings || {}),
  };
  state.fiscalInvoices = state.fiscalInvoices || [];
  state.reportSnapshot = state.reportSnapshot || null;
  state.planFeedbacks = state.planFeedbacks || [];
  return state;
}

export const createId = (prefix) =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

export function loadState() {
  if (memoryState) return clone(memoryState);

  const saved = localStorage.getItem(KEY);
  if (!saved) {
    const state = migrateState(clone(seedData));
    memoryState = state;
    persistState(state);
    return state;
  }

  try {
    const state = migrateState(JSON.parse(saved));
    memoryState = state;
    persistState(state);
    return state;
  } catch {
    const state = migrateState(clone(seedData));
    memoryState = state;
    persistState(state);
    return state;
  }
}

export function saveState(state) {
  memoryState = migrateState(clone(state));
  persistState(memoryState);
}

export function updateState(mutator) {
  const state = loadState();
  mutator(state);
  saveState(state);
  window.dispatchEvent(new CustomEvent("state:changed"));
  return state;
}

export function resetState() {
  memoryState = migrateState(clone(seedData));
  persistState(memoryState);
  window.dispatchEvent(new CustomEvent("state:changed"));
  return migrateState(clone(seedData));
}

export function clearSensitiveState() {
  const current = memoryState || migrateState(clone(seedData));
  memoryState = migrateState({
    ...clone(seedData),
    settings: {
      ...seedData.settings,
      theme: current.settings?.theme || seedData.settings.theme,
      currency: current.settings?.currency || seedData.settings.currency,
    },
    fiscalSettings: clone(seedData.fiscalSettings),
    ...EMPTY_COMPANY_DATA,
  });
  persistState(memoryState);
  return clone(memoryState);
}

export function exportState() {
  const blob = new Blob([JSON.stringify(loadState(), null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "controle-facil-backup.json";
  link.click();
  URL.revokeObjectURL(url);
}
