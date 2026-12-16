import { receiveAccountInSupabase, registerCashClosingInSupabase, registerCashExpenseInSupabase } from "../financeApi.js";
import { icon } from "../icons.js";
import { loadState } from "../store.js";
import { byDateDesc, customerName, displayMoney, escapeHtml, formData, hasPermission, hasPlanFeature, inPeriod, money, parseMoneyInput, shortDate, toast } from "../utils.js";

let cashPeriod = "day";
let cashSelectedDate = localDateValue();

function periodLabel(period) {
  return { day: "hoje", date: "no dia", week: "semana", month: "mês", year: "ano", all: "total" }[period] || "hoje";
}

function localDateValue(date = new Date()) {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

function inCashPeriod(date) {
  if (cashPeriod === "date") {
    return date?.slice(0, 10) === cashSelectedDate;
  }
  return inPeriod(date, cashPeriod);
}

function formatDueDate(value) {
  if (!value) return "Sem vencimento";
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" }).format(new Date(`${value}T12:00:00`));
}

function openReceiveModal(receivableId) {
  const state = loadState();
  const receivable = state.accountsReceivable.find((item) => item.id === receivableId);
  if (!receivable) return;
  const user = state.users.find((item) => item.id === state.session);
  const hideFinancialValues = Boolean(state.settings.hideValues || !hasPermission(user, "viewFinancialValues"));

  const modal = document.createElement("div");
  modal.className = "payment-modal";
  modal.innerHTML = `
    <div class="payment-panel small-panel">
      <span class="eyebrow">Conta a receber</span>
      <h2>${cashMoney(receivable.amount, hideFinancialValues)}</h2>
      <p class="muted">${customerName(state, receivable.customerId)} - ${formatDueDate(receivable.dueDate)}</p>
      <label>Forma de recebimento
        <select name="payment">
          <option>Pix</option>
          <option>Dinheiro</option>
          <option>Débito</option>
          <option>Crédito</option>
          <option>Transferência</option>
        </select>
      </label>
      <div class="form-actions">
        <button class="button ghost" type="button" data-close-receive>Voltar</button>
        <button class="button primary" type="button" data-confirm-receive>Confirmar recebimento</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  modal.querySelector("[data-close-receive]").addEventListener("click", () => modal.remove());
  modal.querySelector("[data-confirm-receive]").addEventListener("click", async () => {
    const payment = modal.querySelector('[name="payment"]').value;
    const button = modal.querySelector("[data-confirm-receive]");
    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = "Recebendo...";

    const result = await receiveAccountInSupabase({ receivableId, payment });
    if (!result.ok) {
      button.disabled = false;
      button.textContent = originalText;
      toast(result.message, "danger");
      return;
    }

    modal.remove();
    toast("Recebimento registrado no caixa.");
  });
}

function wireCash() {
  const form = document.getElementById("cash-form");
  const closingForm = document.getElementById("cash-closing-form");

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = formData(form);
    const button = form.querySelector('button[type="submit"]');
    const originalText = button?.textContent || "";
    if (button) {
      button.disabled = true;
      button.textContent = "Registrando...";
    }

    const result = await registerCashExpenseInSupabase({
      description: data.description,
      amount: parseMoneyInput(data.amount),
      payment: data.payment,
    });

    if (button) {
      button.disabled = false;
      button.textContent = originalText;
    }

    if (!result.ok) {
      toast(result.message, "danger");
      return;
    }

    toast("Despesa registrada no caixa.");
    form.reset();
  });

  closingForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = formData(closingForm);
    const state = loadState();
    const todayMovements = state.cashMovements.filter((item) => inPeriod(item.date, "day"));
    const income = todayMovements.filter((item) => item.type === "entrada").reduce((sum, item) => sum + Number(item.amount), 0);
    const expense = todayMovements.filter((item) => item.type === "saida").reduce((sum, item) => sum + Number(item.amount), 0);
    const openingAmount = parseMoneyInput(data.openingAmount);
    const counted = parseMoneyInput(data.countedAmount);
    const expected = openingAmount + income - expense;
    const button = closingForm.querySelector('button[type="submit"]');
    const originalText = button?.textContent || "";

    if (button) {
      button.disabled = true;
      button.textContent = "Salvando...";
    }

    const result = await registerCashClosingInSupabase({
      openingAmount,
      expectedAmount: expected,
      countedAmount: counted,
      responsible: data.responsible,
      notes: data.notes,
    });

    if (button) {
      button.disabled = false;
      button.textContent = originalText;
    }

    if (!result.ok) {
      toast(result.message, "danger");
      return;
    }

    toast("Fechamento de caixa registrado.");
    closingForm.reset();
  });

  document.querySelectorAll("[data-cash-period]").forEach((button) => {
    button.addEventListener("click", () => {
      cashPeriod = button.dataset.cashPeriod;
      window.dispatchEvent(new CustomEvent("state:changed"));
    });
  });

  document.querySelector("[data-cash-date]")?.addEventListener("change", (event) => {
    cashSelectedDate = event.target.value || localDateValue();
    cashPeriod = "date";
    window.dispatchEvent(new CustomEvent("state:changed"));
  });

  document.querySelector("[data-cash-filter-toggle]")?.addEventListener("click", () => {
    cashPeriod = "date";
    const dateInput = document.querySelector("[data-cash-date]");
    if (dateInput?.showPicker) {
      dateInput.showPicker();
    } else {
      dateInput?.focus();
    }
  });

  document.querySelectorAll("[data-receive-account]").forEach((button) => {
    button.addEventListener("click", () => openReceiveModal(button.dataset.receiveAccount));
  });
}

function cashMoney(value, hideFinancialValues) {
  return displayMoney(value, hideFinancialValues);
}

function movementCards(movements, hideFinancialValues) {
  const cards = movements
    .slice()
    .sort(byDateDesc)
    .map(
      (item) => `
        <div class="ledger-row">
          <div class="ledger-main">
            <strong>${escapeHtml(item.description)}</strong>
            <small>${shortDate(item.date)} - ${escapeHtml(item.payment)}</small>
          </div>
          <div class="ledger-meta">
            <span class="badge ${item.type === "entrada" ? "success" : "warning"}">${item.type === "entrada" ? "Venda" : "Saída"}</span>
            <b>${cashMoney(item.amount, hideFinancialValues)}</b>
          </div>
        </div>
      `
    )
    .join("");

  return cards || '<div class="empty-state compact-empty">Nenhum movimento neste período.</div>';
}

function receivableCards(state, openReceivables, hideFinancialValues) {
  const cards = openReceivables
    .slice()
    .sort(byDateDesc)
    .map(
      (item) => `
        <div class="ledger-row">
          <div class="ledger-main">
            <strong>${customerName(state, item.customerId)}</strong>
            <small>${escapeHtml(item.description || "Venda fiado")} - vence ${formatDueDate(item.dueDate)}</small>
          </div>
          <div class="ledger-meta">
            <b>${cashMoney(item.amount, hideFinancialValues)}</b>
            <button class="button soft" type="button" data-receive-account="${item.id}">Receber</button>
          </div>
        </div>
      `
    )
    .join("");

  return cards || '<div class="empty-state compact-empty">Nenhuma conta em aberto.</div>';
}

function closingCards(cashClosings, hideFinancialValues) {
  const cards = cashClosings
    .slice()
    .sort(byDateDesc)
    .slice(0, 5)
    .map(
      (closing) => `
        <div class="mini-ledger-row">
          <span>${shortDate(closing.date)}</span>
          <strong>${cashMoney(closing.expectedAmount, hideFinancialValues)}</strong>
          <span class="badge ${Number(closing.difference) === 0 ? "success" : "warning"}">${cashMoney(closing.difference, hideFinancialValues)}</span>
        </div>
      `
    )
    .join("");

  return cards || '<div class="empty-state compact-empty">Nenhum fechamento.</div>';
}

function renderCashLegacy() {
  const state = loadState();
  const movements = state.cashMovements.filter((item) => inCashPeriod(item.date));
  const income = movements.filter((item) => item.type === "entrada").reduce((sum, item) => sum + item.amount, 0);
  const expense = movements.filter((item) => item.type === "saida").reduce((sum, item) => sum + item.amount, 0);
  const openReceivables = (state.accountsReceivable || []).filter((item) => item.status === "open");
  const allowReceivables = hasPlanFeature(state, "receivables");
  const openTotal = openReceivables.reduce((sum, item) => sum + Number(item.amount), 0);
  queueMicrotask(wireCash);

  return `
    <div class="cash-page">
      <section class="metrics-grid cash-metrics">
        <article class="metric-card green"><span>Entradas ${periodLabel(cashPeriod)}</span><strong>${money(income)}</strong><small>Vendas realizadas</small></article>
        <article class="metric-card amber"><span>Saídas ${periodLabel(cashPeriod)}</span><strong>${money(expense)}</strong><small>Despesas registradas</small></article>
        <article class="metric-card"><span>Saldo ${periodLabel(cashPeriod)}</span><strong>${money(income - expense)}</strong><small>Resultado filtrado</small></article>
        ${allowReceivables ? `<article class="metric-card"><span>A receber</span><strong>${money(openTotal)}</strong><small>${openReceivables.length} contas em aberto</small></article>` : ""}
      </section>

      <div class="cash-layout">
        <section class="panel cash-history">
          <div class="section-head">
            <div>
              <span class="eyebrow">Histórico</span>
              <h2>Fluxo de caixa</h2>
            </div>
          </div>
          <div class="segmented cash-periods">
            <button class="${cashPeriod === "day" ? "active" : ""}" data-cash-period="day">Dia</button>
            <button class="${cashPeriod === "date" ? "active" : ""}" data-cash-period="date">Escolher dia</button>
            <button class="${cashPeriod === "week" ? "active" : ""}" data-cash-period="week">Semana</button>
            <button class="${cashPeriod === "month" ? "active" : ""}" data-cash-period="month">Mês</button>
            <button class="${cashPeriod === "year" ? "active" : ""}" data-cash-period="year">Ano</button>
            <button class="${cashPeriod === "all" ? "active" : ""}" data-cash-period="all">Todos</button>
          </div>
          <div class="date-filter-box">
            <label>Ver caixa do dia
              <input type="date" value="${cashSelectedDate}" data-cash-date />
            </label>
          </div>
          <div class="ledger-list cash-ledger-list">
            ${movementCards(movements)}
          </div>

          ${
            allowReceivables
              ? `<div class="section-head compact-head">
                  <div>
                    <span class="eyebrow">Fiado</span>
                    <h2>Contas a receber</h2>
                  </div>
                </div>
                <div class="ledger-list cash-ledger-list">
                  ${receivableCards(state, openReceivables)}
                </div>`
              : `<div class="info-box compact-head"><strong>Contas a receber</strong><p>Venda fiado e recebimentos ficam disponíveis em um plano superior.</p></div>`
          }
        </section>

        <aside class="cash-side">
          <form id="cash-form" class="panel form-panel cash-card">
            <div class="section-head">
              <div>
                <span class="eyebrow">Saída</span>
                <h2>Nova despesa</h2>
              </div>
            </div>
            <div class="form-grid cash-form-grid">
              <label>Valor
                <input name="amount" type="number" step="0.01" min="0" required />
              </label>
              <label>Pagamento
                <select name="payment">
                  <option>Pix</option>
                  <option>Dinheiro</option>
                  <option>Crédito</option>
                  <option>Débito</option>
                  <option>Boleto</option>
                  <option>Transferência</option>
                </select>
              </label>
              <label class="span-2">Descrição
                <input name="description" required placeholder="Ex: Compra de embalagem" />
              </label>
            </div>
            <button class="button primary wide" type="submit">Registrar saída</button>
          </form>

          <form id="cash-closing-form" class="panel form-panel cash-card">
            <div class="section-head">
              <div>
                <span class="eyebrow">Fechamento</span>
                <h2>Fechar caixa</h2>
              </div>
            </div>
            <div class="form-grid cash-form-grid">
              <label>Saldo inicial
                <input name="openingAmount" type="number" step="0.01" min="0" value="0" />
              </label>
              <label>Valor contado
                <input name="countedAmount" type="number" step="0.01" min="0" required />
              </label>
              <label class="span-2">Responsável
                <input name="responsible" required placeholder="Quem fechou o caixa" />
              </label>
              <label class="span-2">Observações
                <input name="notes" placeholder="Ex: diferenca por troco, sangria..." />
              </label>
            </div>
            <button class="button soft wide" type="submit">Registrar fechamento</button>
          </form>

          <section class="panel cash-card cash-closing-card">
            <div class="section-head">
              <div>
                <span class="eyebrow">Fechamentos</span>
                <h2>Conferências</h2>
              </div>
            </div>
            <div class="mini-ledger-list">
              ${closingCards(state.cashClosings)}
            </div>
          </section>
        </aside>
      </div>
    </div>
  `;
}

export function renderCash() {
  const state = loadState();
  const user = state.users.find((item) => item.id === state.session);
  const hideFinancialValues = Boolean(state.settings.hideValues || !hasPermission(user, "viewFinancialValues"));
  const movements = state.cashMovements.filter((item) => inCashPeriod(item.date));
  const income = movements.filter((item) => item.type === "entrada").reduce((sum, item) => sum + item.amount, 0);
  const expense = movements.filter((item) => item.type === "saida").reduce((sum, item) => sum + item.amount, 0);
  const balance = income - expense;
  const openReceivables = (state.accountsReceivable || []).filter((item) => item.status === "open");
  const allowReceivables = hasPlanFeature(state, "receivables");
  const openTotal = openReceivables.reduce((sum, item) => sum + Number(item.amount), 0);
  const today = localDateValue();
  const dueLimit = localDateValue(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
  const dueSoon = openReceivables.filter((item) => item.dueDate && item.dueDate >= today && item.dueDate <= dueLimit);
  const overdue = openReceivables.filter((item) => item.dueDate && item.dueDate < today);
  const receivableDueSoonTotal = dueSoon.reduce((sum, item) => sum + Number(item.amount), 0);
  const overdueTotal = overdue.reduce((sum, item) => sum + Number(item.amount), 0);
  const cashLabel = { day: "hoje", date: "no dia", week: "na semana", month: "no m&ecirc;s", year: "no ano", all: "total" }[cashPeriod] || "hoje";
  queueMicrotask(wireCash);

  const statCard = ({ tone = "green", title, value, detail, iconName }) => `
    <article class="cash-premium-stat ${tone}">
      <div class="cash-stat-icon">${icon(iconName, 24)}</div>
      <div>
        <span>${title}</span>
        <strong>${value}</strong>
        <small>${detail}</small>
      </div>
      <i class="cash-sparkline"></i>
    </article>
  `;

  const receivableSummary = allowReceivables
    ? `
      <section class="cash-premium-card cash-receivables-card">
        <div class="cash-card-title">
          <div>
            <span class="eyebrow">Fiado</span>
            <h2>Contas a receber</h2>
          </div>
        </div>
        <div class="cash-receivable-grid">
          <article>
            <span class="cash-stat-icon mini">${icon("cash", 18)}</span>
            <small>Total a receber</small>
            <strong>${cashMoney(openTotal, hideFinancialValues)}</strong>
          </article>
          <article>
            <span class="cash-stat-icon mini blue">${icon("users", 18)}</span>
            <small>Contas em aberto</small>
            <strong>${openReceivables.length}</strong>
          </article>
          <article>
            <span class="cash-stat-icon mini amber">${icon("receipt", 18)}</span>
            <small>A vencer em 7 dias</small>
            <strong>${cashMoney(receivableDueSoonTotal, hideFinancialValues)}</strong>
          </article>
          <article>
            <span class="cash-stat-icon mini red">${icon("receipt", 18)}</span>
            <small>Vencidas</small>
            <strong>${cashMoney(overdueTotal, hideFinancialValues)}</strong>
          </article>
        </div>
        <div class="cash-receivable-list">
          ${receivableCards(state, openReceivables, hideFinancialValues)}
        </div>
      </section>
    `
    : `<div class="info-box cash-premium-card"><strong>Contas a receber</strong><p>Venda fiado e recebimentos ficam dispon&iacute;veis em um plano superior.</p></div>`;

  return `
    <div class="cash-page cash-premium">
      <div class="cash-premium-toolbar">
        <span class="cash-date-pill">${icon("receipt", 16)} ${new Intl.DateTimeFormat("pt-BR").format(new Date(`${cashSelectedDate}T12:00:00`))}</span>
        <button class="cash-filter-pill" type="button" data-cash-filter-toggle>${icon("settings", 16)} Filtros</button>
      </div>

      <section class="cash-premium-stats">
        ${statCard({ title: `Entradas ${cashLabel}`, value: cashMoney(income, hideFinancialValues), detail: "Vendas realizadas", iconName: "cash", tone: "green" })}
        ${statCard({ title: `Sa&iacute;das ${cashLabel}`, value: cashMoney(expense, hideFinancialValues), detail: "Despesas registradas", iconName: "swap", tone: "amber" })}
        ${statCard({ title: `Saldo ${cashLabel}`, value: cashMoney(balance, hideFinancialValues), detail: "Resultado filtrado", iconName: "cash", tone: "blue" })}
        ${
          allowReceivables
            ? statCard({ title: "A receber", value: cashMoney(openTotal, hideFinancialValues), detail: `${openReceivables.length} contas em aberto`, iconName: "users", tone: "purple" })
            : ""
        }
      </section>

      <div class="cash-layout cash-premium-layout">
        <main class="cash-main-column">
          <section class="cash-premium-card cash-flow-card">
            <div class="cash-card-title">
              <div>
                <span class="eyebrow">Hist&oacute;rico</span>
                <h2>Fluxo de caixa</h2>
              </div>
            </div>
            <div class="segmented cash-periods cash-premium-periods">
              <button class="${cashPeriod === "day" ? "active" : ""}" data-cash-period="day">Dia</button>
              <button class="${cashPeriod === "date" ? "active" : ""}" data-cash-period="date">Escolher dia</button>
              <button class="${cashPeriod === "week" ? "active" : ""}" data-cash-period="week">Semana</button>
              <button class="${cashPeriod === "month" ? "active" : ""}" data-cash-period="month">M&ecirc;s</button>
              <button class="${cashPeriod === "year" ? "active" : ""}" data-cash-period="year">Ano</button>
              <button class="${cashPeriod === "all" ? "active" : ""}" data-cash-period="all">Todos</button>
            </div>
            <div class="date-filter-box cash-date-filter">
              <label>Ver caixa do dia
                <input type="date" value="${cashSelectedDate}" data-cash-date />
              </label>
            </div>
            <div class="ledger-list cash-ledger-list cash-premium-ledger">
              ${movementCards(movements, hideFinancialValues)}
            </div>
          </section>

          ${receivableSummary}

          <section class="cash-premium-card cash-insight-card">
            <div class="cash-stat-icon mini">${icon("chart", 18)}</div>
            <div>
              <strong>Dica inteligente</strong>
              <p>Use o fechamento de caixa no fim do expediente para comparar o valor contado com o saldo esperado.</p>
            </div>
          </section>
        </main>

        <aside class="cash-side cash-premium-side">
          <form id="cash-form" class="cash-premium-card form-panel cash-card">
            <div class="cash-card-title">
              <div>
                <span class="eyebrow">Sa&iacute;da</span>
                <h2>Nova despesa</h2>
              </div>
            </div>
            <div class="form-grid cash-form-grid">
              <label>Valor
                <input name="amount" inputmode="decimal" required placeholder="R$ 0,00" />
              </label>
              <label>Pagamento
                <select name="payment">
                  <option>Pix</option>
                  <option>Dinheiro</option>
                  <option>Cr&eacute;dito</option>
                  <option>D&eacute;bito</option>
                  <option>Boleto</option>
                  <option>Transfer&ecirc;ncia</option>
                </select>
              </label>
              <label class="span-2">Descri&ccedil;&atilde;o
                <input name="description" required placeholder="Ex: Compra de embalagem" />
              </label>
            </div>
            <button class="button primary wide" type="submit">${icon("swap", 18)} Registrar sa&iacute;da</button>
          </form>

          <form id="cash-closing-form" class="cash-premium-card form-panel cash-card">
            <div class="cash-card-title">
              <div>
                <span class="eyebrow">Fechamento</span>
                <h2>Fechar caixa</h2>
              </div>
            </div>
            <div class="form-grid cash-form-grid">
              <label>Saldo inicial
                <input name="openingAmount" inputmode="decimal" value="0" />
              </label>
              <label>Valor contado
                <input name="countedAmount" inputmode="decimal" required />
              </label>
              <label class="span-2">Respons&aacute;vel
                <input name="responsible" required placeholder="Quem fechou o caixa" />
              </label>
              <label class="span-2">Observa&ccedil;&otilde;es
                <input name="notes" placeholder="Ex: diferen&ccedil;a por troco, sangria..." />
              </label>
            </div>
            <button class="button primary wide" type="submit">${icon("cash", 18)} Registrar fechamento</button>
          </form>

          <section class="cash-premium-card cash-card cash-closing-card">
            <div class="cash-card-title">
              <div>
                <span class="eyebrow">Fechamentos</span>
                <h2>Confer&ecirc;ncias</h2>
              </div>
            </div>
            <div class="mini-ledger-list">
              ${closingCards(state.cashClosings, hideFinancialValues)}
            </div>
          </section>
        </aside>
      </div>
    </div>
  `;
}
