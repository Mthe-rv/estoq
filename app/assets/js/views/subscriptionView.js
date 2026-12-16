import { startCheckout } from "../billingApi.js";
import { loadState } from "../store.js";
import { currentAccessPlan, currentPlan, money, planLimitText, planPrice, planRules, toast, trialDaysLeft, trialEndsAt } from "../utils.js";

const statusLabels = {
  trial: "Teste grátis",
  trial_expired: "Teste encerrado",
  demo: "Demo Premium",
  active: "Ativo",
  past_due: "Pagamento pendente",
  canceled: "Cancelado",
  blocked: "Bloqueado",
};

const planFeatures = {
  starter: ["150 produtos", "2 usuários", "1 empresa", "Vendas e estoque", "Clientes e caixa", "Leitor de código"],
  professional: ["300 produtos", "5 usuários", "1 empresa", "Fiado e contas a receber", "Fornecedores", "Relatórios gerenciais"],
  premium: ["Produtos ilimitados", "Usuários ilimitados", "Múltiplas empresas", "Auditoria", "Suporte prioritário"],
};

let syncedSubscriptionCompanyId = "";
let autoCheckoutStarted = "";

const planAliases = {
  essencial: "starter",
  starter: "starter",
  basico: "starter",
  básico: "starter",
  profissional: "professional",
  professional: "professional",
  premium: "premium",
};

function checkoutPlanFromUrl() {
  const query = window.location.hash.split("?")[1] || "";
  const plan = new URLSearchParams(query).get("checkout") || "";
  return planAliases[plan.toLowerCase()] || "";
}

function trialInfo(settings) {
  return { endsAt: trialEndsAt(settings), daysLeft: trialDaysLeft(settings), trialDays: 15 };
}

function statusTone(status) {
  if (status === "canceling") return "warning";
  if (status === "active" || status === "demo") return "success";
  if (status === "trial" || status === "trial_expired") return "warning";
  return "danger";
}

function subscriptionDisplayStatus(settings) {
  if (settings.demoAccess) return "demo";
  if (settings.subscriptionStatus === "active" && settings.subscriptionCancelAtPeriodEnd) return "canceling";
  if (settings.subscriptionStatus === "trial" && trialInfo(settings).daysLeft <= 0) return "trial_expired";
  return settings.subscriptionStatus || "trial";
}

function dateOnly(value) {
  if (!value) return "";
  return new Intl.DateTimeFormat("pt-BR").format(new Date(value));
}

function usageBar(label, current, limitText, percent) {
  return `
    <div class="usage-line">
      <div>
        <strong>${label}</strong>
        <span>${current}/${limitText}</span>
      </div>
      <div class="usage-track"><span style="width:${Math.min(percent, 100)}%"></span></div>
    </div>
  `;
}

function planCanFitUsage(plan, state) {
  const rules = planRules[plan];
  const productLimit = rules.maxProducts;
  const userLimit = rules.maxUsers;
  const companyLimit = rules.maxCompanies;
  const companyCount = Math.max(1, state.companies?.length || 1);
  return (
    (productLimit === Infinity || state.products.length <= productLimit) &&
    (userLimit === Infinity || state.users.length <= userLimit) &&
    (companyLimit === Infinity || companyCount <= companyLimit)
  );
}

function hasWivenSubscription(settings = {}) {
  if (settings.demoAccess) return false;
  return Boolean(
    settings.wivenSubscriptionId ||
      settings.wivenTransactionId ||
      (settings.paymentProvider === "wiven" && settings.subscriptionStatus === "active")
  );
}
function planCard(key, activePlan, state, status, billingLinked) {
  const plan = planRules[key];
  const active = key === activePlan;
  const canFit = planCanFitUsage(key, state);
  const paidActivePlan = active && status === "active";
  const lockedByBilling = billingLinked && ["trial", "active", "past_due"].includes(status);
  const buttonText = lockedByBilling
    ? active
      ? status === "trial"
        ? "Plano escolhido"
        : "Plano atual"
      : "Use a central"
    : paidActivePlan
      ? "Plano atual"
      : canFit
        ? "Começar teste grátis"
        : "Uso acima do limite";
  return `
    <article class="subscription-plan ${active ? "active-plan" : ""}">
      <div>
        <span class="eyebrow">${plan.tagline}</span>
        <h3>${plan.label}</h3>
        <strong>${money(planPrice(key))}<small>/mês</small></strong>
      </div>
      <ul>
        ${planFeatures[key].map((feature) => `<li>${feature}</li>`).join("")}
      </ul>
      <button class="button ${paidActivePlan || lockedByBilling ? "ghost" : "soft"} wide" type="button" data-select-subscription-plan="${key}" ${paidActivePlan || lockedByBilling ? "disabled" : ""}>
        ${buttonText}
      </button>
      ${lockedByBilling && !active ? '<small class="muted">Altere o plano pela central da assinatura.</small>' : ""}
      ${!paidActivePlan && !lockedByBilling && canFit ? '<small class="muted">Ative com segurança na Wiven. A primeira cobrança acontece somente após os 15 dias grátis. Cancele antes disso sem cobrança.</small>' : ""}
      ${!canFit && !active ? '<small class="muted">Reduza produtos/usuários antes de mudar para este plano.</small>' : ""}
    </article>
  `;
}

function wireSubscription() {
  document.querySelectorAll("[data-select-subscription-plan]").forEach((button) => {
    button.addEventListener("click", async () => {
      const plan = button.dataset.selectSubscriptionPlan;
      const state = loadState();
      if (!planCanFitUsage(plan, state)) {
        toast("Seu uso atual está acima do limite deste plano.", "danger");
        return;
      }
      const originalText = button.textContent;
      button.disabled = true;
      button.textContent = "Preparando teste grátis...";

      const result = await startCheckout(plan);

      button.disabled = false;
      button.textContent = originalText;

      if (!result.ok) {
        toast(result.message, "danger");
        return;
      }
    });
  });


}

function autoStartCheckoutIfRequested(state, status, displayStatus) {
  const plan = checkoutPlanFromUrl();
  if (!plan || autoCheckoutStarted === plan || status === "active") return;
  if (!planCanFitUsage(plan, state)) {
    toast("Seu uso atual está acima do limite deste plano.", "danger");
    history.replaceState({}, "", `${window.location.pathname}#/subscription`);
    return;
  }

  autoCheckoutStarted = plan;
  history.replaceState({}, "", `${window.location.pathname}#/subscription`);
  toast("Ativando seu teste grátis. Cancele antes dos 15 dias sem cobrança.");
  startCheckout(plan).then((result) => {
    if (!result.ok) {
      autoCheckoutStarted = "";
      toast(result.message, "danger");
    }
  });
}

function subscriptionNoteText({ displayStatus, status, cancelDate, trial, settings }) {
  if (settings.demoAccess) {
    return "Conta demo oficial com Premium permanente, sem prazo de expiracao e sem limitacao de teste.";
  }

  if (displayStatus === "canceling") {
    return `Seu plano continua ativo até ${dateOnly(cancelDate)}. Depois dessa data, novos cadastros e vendas ficarão bloqueados até reativar a assinatura. Seus dados permanecem salvos para uma futura reativação.`;
  }

  if (displayStatus === "trial_expired") {
    return `O teste grátis terminou. Agora vale o plano escolhido para a empresa: ${planRules[currentPlan(settings)].label}.`;
  }

  if (status === "trial") {
    return `Durante os 15 dias de teste, os principais recursos Premium ficam liberados para sua empresa. Depois do teste, passa a valer automaticamente o plano escolhido: ${planRules[currentPlan(settings)].label}.`;
  }

  if (status === "canceled") {
    return "Assinatura cancelada. Seus dados permanecem salvos. Escolha um plano para reativar o acesso completo da empresa quando quiser.";
  }

  if (status === "past_due") {
    return "Existe uma pendência no pagamento. Regularize para manter o acesso completo da empresa.";
  }

  if (status === "blocked") {
    return "O acesso está temporariamente bloqueado. Regularize a assinatura para continuar usando.";
  }

  return "A assinatura da empresa está ativa e seus limites são aplicados automaticamente conforme o plano contratado. Cancelar a assinatura não apaga os dados da empresa.";
}

export function renderSubscription() {
  const state = loadState();
  const activePlan = currentPlan(state);
  const accessPlan = currentAccessPlan(state);
  const settings = state.settings;
  const status = settings.subscriptionStatus || "trial";
  const displayStatus = subscriptionDisplayStatus(settings);
  const cancelDate = "";
  const trial = trialInfo(settings);
  const productLimit = planLimitText(state, "maxProducts");
  const userLimit = planLimitText(state, "maxUsers");
  const companyLimit = planLimitText(state, "maxCompanies");
  const companyCount = Math.max(1, state.companies?.length || 1);
  const productPercent = productLimit === "ilimitado" ? 8 : (state.products.length / Number(productLimit || 1)) * 100;
  const userPercent = userLimit === "ilimitado" ? 8 : (state.users.length / Number(userLimit || 1)) * 100;
  const companyPercent = companyLimit === "ilimitado" ? 8 : (companyCount / Number(companyLimit || 1)) * 100;
  const trialActive = displayStatus === "trial";
  const demoActive = displayStatus === "demo";
  const billingLinked = hasWivenSubscription(settings);
  const subscriptionActive = status === "active" && hasWivenSubscription(settings);
  const statusTitle = demoActive ? "Premium permanente" : trialActive ? "Premium em teste" : planRules[accessPlan].label;
  const statusSubtitle = displayStatus === "canceling"
    ? `Ativo até ${dateOnly(cancelDate)}`
    : demoActive
      ? "Conta demo oficial sem expiracao"
    : trialActive
      ? `${trial.daysLeft} dia(s) restantes. Plano contratado: ${planRules[activePlan].label}`
      : displayStatus === "trial_expired"
        ? `Plano escolhido: ${planRules[activePlan].label}`
        : "Plano da empresa";
  queueMicrotask(wireSubscription);
  if (!settings.demoAccess) {
    queueMicrotask(() => autoStartCheckoutIfRequested(state, status, displayStatus));
    queueMicrotask(() => syncSubscriptionInBackground(state));
  }

  return `
    <div class="subscription-page">
      <section class="subscription-hero">
        <div>
          <span class="eyebrow">Plano da empresa</span>
          <h2>${settings.companyName}</h2>
          <p>Escolha, acompanhe e gerencie o plano ideal para o crescimento do seu negócio.</p>
        </div>
        <div class="subscription-status">
          <span class="badge ${statusTone(displayStatus)}">${displayStatus === "canceling" ? "Cancelamento agendado" : statusLabels[displayStatus] || statusLabels[status] || status}</span>
          <strong>${statusTitle}</strong>
          <small>${statusSubtitle}</small>
        </div>
      </section>

      <section class="subscription-grid">
        <article class="panel subscription-summary">
          <div class="section-head">
            <div>
              <span class="eyebrow">Uso atual</span>
              <h2>Limites da empresa</h2>
            </div>
          </div>
          ${usageBar("Produtos", state.products.length, productLimit, productPercent)}
          ${usageBar("Usuários", state.users.length, userLimit, userPercent)}
          ${usageBar("Empresas", companyCount, companyLimit, companyPercent)}
          <div class="subscription-note">
            <strong>Status: ${displayStatus === "canceling" ? "Cancelamento agendado" : statusLabels[displayStatus] || statusLabels[status] || status}</strong>
            <p>${subscriptionNoteText({ displayStatus, status, cancelDate, trial, settings })}</p>
          </div>
        </article>

        <article class="panel subscription-action">
          <span class="eyebrow">Assinatura</span>
          <h2>${settings.demoAccess ? "Conta demo liberada" : subscriptionActive ? "Assinatura ativa" : "Ativar teste gratis"}</h2>
          <p>${settings.demoAccess ? "Esta empresa e a demo oficial do ESTOQ e permanece com Premium liberado para apresentacoes e testes internos." : subscriptionActive ? "Pagamento processado com seguranca pela Wiven. Para solicitar cancelamento ou suporte de cobranca, fale com o ESTOQ." : "Voce sera direcionado para a Wiven para confirmar sua assinatura com seguranca. A primeira cobranca acontece somente apos os 15 dias gratis. Voce pode cancelar a qualquer momento; se cancelar antes do fim do teste, nao sera cobrado e seus dados permanecem salvos."}</p>
          ${
            settings.demoAccess
              ? `<button class="button primary wide" type="button" disabled>Premium permanente</button>`
              : subscriptionActive
                ? `<button class="button primary wide" type="button" disabled>Plano ativo pela Wiven</button>`
                : `<button class="button primary wide" type="button" data-select-subscription-plan="${activePlan}">Comecar 15 dias gratis</button>`
          }
        </article>
      </section>

      <section class="subscription-plans">
        ${Object.keys(planRules).map((key) => planCard(key, activePlan, state, status, billingLinked)).join("")}
      </section>
    </div>
  `;
}
