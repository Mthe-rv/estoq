import { loadState, updateState } from "../store.js";
import { icon } from "../icons.js";
import { syncStockMovementsFromSupabase } from "../inventoryApi.js";
import { syncProductsFromSupabase } from "../productsApi.js";
import { syncFinanceFromSupabase, syncSalesFromSupabase } from "../salesApi.js";
import { byDateDesc, customerName, daysUntilDate, displayMoney, escapeHtml, hasPermission, hasPlanFeature, isToday, localDateKey, productName, productValidity, shortDate, toast } from "../utils.js";

const dashboardMessages = [
  "Bíblica: Entregue seus planos ao Senhor e avance com sabedoria hoje.",
  "Motivacional: Pequenas vendas bem registradas constroem uma empresa forte.",
  "Financeira: Lucro bom nasce de estoque certo, caixa claro e decisão rápida.",
  "Bíblica: Seja fiel no pouco, cuide bem do que está em suas mãos.",
  "Motivacional: O movimento de hoje vira o crescimento de amanhã.",
  "Financeira: Dinheiro parado em estoque errado também custa caro.",
];

let dashboardMessageIndex = 0;
let dashboardMessageTimer = null;
let dashboardValuesToggleBound = false;

function bindDashboardValuesToggle() {
  if (dashboardValuesToggleBound) return;
  dashboardValuesToggleBound = true;

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-toggle-values]");
    if (!button) return;

    const currentState = loadState();
    const user = currentState.users.find((item) => item.id === currentState.session);
    if (!hasPermission(user, "viewFinancialValues")) {
      toast(`${user?.role === "seller" ? "Vendedor" : "Caixa"} não tem permissão para visualizar valores financeiros.`, "danger");
      return;
    }

    button.disabled = true;
    const updatedState = updateState((state) => {
      state.settings.hideValues = !Boolean(state.settings.hideValues);
    });
    button.innerHTML = `${icon("receipt", 16)} ${updatedState.settings.hideValues ? "Mostrar valores" : "Ocultar valores"}`;
    button.disabled = false;
    toast("Visualização de valores atualizada.");
  });
}

function metric(label, value, helper, tone = "") {
  return `
    <article class="metric-card ${tone}">
      <span>${label}</span>
      <strong>${value}</strong>
      <small>${helper}</small>
    </article>
  `;
}

function quickAction(route, title, helper, iconName, tone = "") {
  return `
    <button class="quick-action ${tone}" type="button" data-route="${route}">
      ${icon(iconName, 22)}
      <span>
        <strong>${title}</strong>
        <small>${helper}</small>
      </span>
    </button>
  `;
}

function setupStep({ title, helper, route, action, done }) {
  return `
    <article class="setup-step ${done ? "done" : ""}">
      <div class="setup-step-status">${done ? "OK" : "!"}</div>
      <div>
        <strong>${title}</strong>
        <small>${helper}</small>
      </div>
      <button class="button ${done ? "ghost" : "soft"}" type="button" data-route="${route}">${action}</button>
    </article>
  `;
}

function onboardingPanel(state, user) {
  if (state.settings.onboardingDismissed || user?.role !== "owner") return "";

  const companyDone = Boolean(state.settings.companyName && state.settings.ownerName);
  const productDone = state.products.some((product) => product.active !== false);
  const stockDone = state.stockMovements.some((movement) => movement.type === "entrada") || state.products.some((product) => Number(product.stock || 0) > 0);
  const teamDone = state.users.some((member) => member.companyId === state.settings.companyId && member.role !== "owner" && member.active !== false);
  const saleDone = state.sales.some(validSale);
  const steps = [
    { title: "Dados da empresa", helper: "Confirme nome, responsável e preferências.", route: "/settings", action: "Ajustar", done: companyDone },
    { title: "Primeiro produto", helper: "Cadastre produtos com preço, estoque mínimo e código.", route: "/products", action: "Cadastrar", done: productDone },
    { title: "Entrada de estoque", helper: "Informe a quantidade inicial para vender com segurança.", route: "/inventory", action: "Entrada", done: stockDone },
    { title: "Equipe", helper: "Cadastre gerente, caixa ou vendedor com permissão correta.", route: "/settings", action: "Adicionar", done: teamDone },
    { title: "Venda teste", helper: "Registre uma venda simples e confira caixa e estoque.", route: "/sale", action: "Vender", done: saleDone },
  ];
  const completed = steps.filter((step) => step.done).length;
  const progress = Math.round((completed / steps.length) * 100);

  return `
    <section class="onboarding-panel">
      <div class="onboarding-head">
        <div>
          <span class="eyebrow">Primeiros passos</span>
          <h2>Deixe sua loja pronta para vender</h2>
          <p>${completed} de ${steps.length} passos concluídos. Siga essa ordem para configurar sem complicação.</p>
        </div>
        <button class="button ghost" type="button" data-dismiss-onboarding>Ocultar guia</button>
      </div>
      <div class="setup-progress" aria-label="Progresso do onboarding">
        <span style="width:${progress}%"></span>
      </div>
      <div class="setup-steps">
        ${steps.map(setupStep).join("")}
      </div>
    </section>
  `;
}

function validSale(sale) {
  return !["canceled", "refunded"].includes(sale.status);
}

function salesChart(sales, hideValues) {
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - (6 - index));
    return localDateKey(date);
  });
  const totals = days.map((day) =>
    sales
      .filter((sale) => localDateKey(sale.date) === day)
      .reduce((sum, sale) => sum + Number(sale.total), 0)
  );
  const max = Math.max(...totals, 1);
  const weekTotal = totals.reduce((sum, total) => sum + total, 0);
  const bestDay = totals.reduce((best, total, index) => (total > best.total ? { total, index } : best), { total: 0, index: 0 });

  return `
    <div class="chart-card modern-chart-card">
      <div class="section-head">
        <div>
          <span class="eyebrow">Últimos 7 dias</span>
          <h2>Vendas</h2>
        </div>
        ${icon("chart")}
      </div>
      <div class="chart-summary">
        <strong>${displayMoney(weekTotal, hideValues)}</strong>
        <span>Melhor dia: ${days[bestDay.index].slice(5).replace("-", "/")}</span>
      </div>
      <div class="bar-chart">
        ${totals
          .map(
            (total, index) => `
              <div class="bar-column">
                <span style="height:${Math.max(12, (total / max) * 100)}%" title="${displayMoney(total, hideValues)}"></span>
                <small>${days[index].slice(5).replace("-", "/")}</small>
              </div>
            `
          )
          .join("")}
      </div>
    </div>
  `;
}

function recentMovementCards(state, recent) {
  const cards = recent
    .map(
      (item) => `
        <div class="ledger-row dashboard-ledger-row">
          <div class="ledger-main">
            <strong>${productName(state, item.productId)}</strong>
            <small>${shortDate(item.date)} - ${escapeHtml(item.reason)}</small>
          </div>
          <div class="ledger-meta">
            <span class="badge ${item.type === "entrada" ? "success" : "warning"}">${item.type}</span>
            <b>${item.qty} un.</b>
          </div>
        </div>
      `
    )
    .join("");

  return cards || '<div class="empty-state compact-empty">Nenhuma movimentação registrada ainda.</div>';
}

function saleItemQty(item) {
  return Number(item?.qty ?? item?.quantity ?? 0);
}

function productSalesInPeriod(sales, productId, days) {
  const since = new Date();
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - days);

  return sales
    .filter((sale) => new Date(sale.date) >= since)
    .flatMap((sale) => sale.items || [])
    .filter((item) => item.productId === productId)
    .reduce((sum, item) => sum + saleItemQty(item), 0);
}

function shoppingListPanel(state, sales) {
  const activeProducts = state.products.filter((product) => product.active !== false);
  const suggestions = activeProducts
    .map((product) => {
      const stock = Number(product.stock || 0);
      const minStock = Number(product.minStock || 0);
      const sold30 = productSalesInPeriod(sales, product.id, 30);
      const avgDaily = sold30 / 30;
      const projectedNeed = Math.ceil(avgDaily * 14);
      const missingForMin = Math.max(0, minStock - stock);
      const missingForDemand = Math.max(0, projectedNeed - stock);
      const suggestedQty = Math.max(missingForMin, missingForDemand);
      const daysLeft = avgDaily > 0 ? Math.floor(stock / avgDaily) : null;
      const validity = productValidity(product);

      if (suggestedQty <= 0 && !(validity.days !== null && validity.days <= 30)) return null;

      const reasons = [];
      if (missingForMin > 0) reasons.push("abaixo do estoque minimo");
      if (missingForDemand > 0) reasons.push(`vende cerca de ${avgDaily.toFixed(1)} por dia`);
      if (daysLeft !== null && daysLeft <= 14) reasons.push(`pode acabar em ${daysLeft} dia(s)`);
      if (validity.days !== null && validity.days <= 30) reasons.push(validity.label.toLowerCase());

      return {
        product,
        suggestedQty: Math.max(1, suggestedQty),
        priority: missingForMin > 0 || (daysLeft !== null && daysLeft <= 7) ? 3 : 2,
        reasons: reasons.length ? reasons.join(", ") : "acompanhar reposicao",
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.priority - a.priority || b.suggestedQty - a.suggestedQty)
    .slice(0, 6);

  return `
    <section class="panel smart-panel">
      <div class="section-head">
        <div>
          <span class="eyebrow">Compra inteligente</span>
          <h2>Lista de compras sugerida</h2>
          <small class="muted">Baseada em estoque minimo, vendas recentes e validade dos produtos.</small>
        </div>
        <button class="button soft compact-button" type="button" data-route="/suppliers">Fornecedores</button>
      </div>
      <div class="smart-list">
        ${
          suggestions.length
            ? suggestions
                .map(
                  ({ product, suggestedQty, reasons }) => `
                    <article class="smart-row">
                      <div>
                        <strong>${escapeHtml(product.name)}</strong>
                        <small>${escapeHtml(reasons)}</small>
                      </div>
                      <span class="badge warning">Comprar ${suggestedQty} ${escapeHtml(product.unit || "un")}</span>
                    </article>
                  `
                )
                .join("")
            : '<p class="empty-state compact-empty">Nenhuma compra urgente sugerida agora.</p>'
        }
      </div>
    </section>
  `;
}

function storeHealthPanel(state, sales, lowStock, openReceivables, hideValues) {
  const activeProducts = state.products.filter((product) => product.active !== false);
  const todayTotal = sales.filter((sale) => isToday(sale.date)).reduce((sum, sale) => sum + Number(sale.total), 0);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayKey = localDateKey(yesterday);
  const yesterdayTotal = sales
    .filter((sale) => localDateKey(sale.date) === yesterdayKey)
    .reduce((sum, sale) => sum + Number(sale.total), 0);
  const nearExpiry = activeProducts.filter((product) => {
    const days = daysUntilDate(product.expirationDate);
    return days !== null && days >= 0 && days <= 30;
  });
  const staleProducts = activeProducts.filter((product) => productSalesInPeriod(sales, product.id, 60) <= 0);
  const stockValue = activeProducts.reduce((sum, product) => sum + Number(product.stock || 0) * Number(product.cost || 0), 0);
  const trendText =
    todayTotal > yesterdayTotal
      ? "Hoje esta acima de ontem"
      : todayTotal < yesterdayTotal
        ? "Hoje esta abaixo de ontem"
        : "Hoje esta no mesmo ritmo";

  const cards = [
    { label: "Estoque baixo", value: lowStock.length, helper: "produtos pedindo reposicao", tone: lowStock.length ? "warning" : "success" },
    { label: "Validade", value: nearExpiry.length, helper: "itens vencendo em ate 30 dias", tone: nearExpiry.length ? "warning" : "success" },
    { label: "Parados", value: staleProducts.length, helper: "sem venda nos ultimos 60 dias", tone: staleProducts.length ? "warning" : "success" },
    { label: "A receber", value: openReceivables.length, helper: `${displayMoney(openReceivables.reduce((sum, item) => sum + Number(item.amount), 0), hideValues)} pendente`, tone: openReceivables.length ? "warning" : "success" },
    { label: "Capital em estoque", value: displayMoney(stockValue, hideValues), helper: trendText, tone: "info" },
  ];

  return `
    <section class="panel smart-panel">
      <div class="section-head">
        <div>
          <span class="eyebrow">Diagnostico</span>
          <h2>Saude da loja</h2>
          <small class="muted">Um resumo rapido para saber onde olhar primeiro.</small>
        </div>
      </div>
      <div class="health-grid">
        ${cards
          .map(
            (card) => `
              <article class="health-card ${card.tone}">
                <span>${card.label}</span>
                <strong>${card.value}</strong>
                <small>${card.helper}</small>
              </article>
            `
          )
          .join("")}
      </div>
    </section>
  `;
}

function saleTotal(sale) {
  return Number(sale?.total || 0);
}

function saleCost(state, sale) {
  return (sale.items || []).reduce((sum, item) => {
    const product = state.products.find((entry) => entry.id === item.productId);
    return sum + Number(product?.cost || item.cost || 0) * saleItemQty(item);
  }, 0);
}

function monthKey(date) {
  const value = new Date(date);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}`;
}

function currentMonthKey() {
  return monthKey(new Date());
}

function previousMonthKey() {
  const value = new Date();
  value.setMonth(value.getMonth() - 1);
  return monthKey(value);
}

function percentChange(current, previous) {
  if (!previous && current > 0) return "+100%";
  if (!previous) return "0%";
  const change = ((current - previous) / previous) * 100;
  return `${change > 0 ? "+" : ""}${Math.round(change)}%`;
}

function trendTone(current, previous) {
  if (current > previous) return "positive";
  if (current < previous) return "negative";
  return "neutral";
}

function daysSeries(sales, days = 7) {
  return Array.from({ length: days }, (_, index) => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - (days - 1 - index));
    const key = localDateKey(date);
    const total = sales.filter((sale) => localDateKey(sale.date) === key).reduce((sum, sale) => sum + saleTotal(sale), 0);
    return { key, label: key.slice(5).replace("-", "/"), total };
  });
}

function sparkline(values) {
  const max = Math.max(...values, 1);
  const points = values
    .map((value, index) => {
      const x = values.length <= 1 ? 0 : (index / (values.length - 1)) * 100;
      const y = 34 - (Number(value || 0) / max) * 28;
      return `${x},${y}`;
    })
    .join(" ");

  return `
    <svg class="kpi-sparkline" viewBox="0 0 100 38" role="img" aria-label="Tendência">
      <polyline points="${points}" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"></polyline>
    </svg>
  `;
}

function kpiCard({ label, value, helper, iconName = "chart", tone = "default", data = [] }) {
  return `
    <article class="premium-kpi ${tone}">
      <div class="premium-kpi-icon">${icon(iconName, 21)}</div>
      <div class="premium-kpi-body">
        <span>${label}</span>
        <strong>${value}</strong>
        <small>${helper}</small>
      </div>
      ${sparkline(data.length ? data : [0, 1, 1, 2, 2, 3, 4])}
    </article>
  `;
}

function heroInsight(label, value, helper, tone = "") {
  return `
    <article class="hero-insight ${tone}">
      <span>${label}</span>
      <strong>${value}</strong>
      <small>${helper}</small>
    </article>
  `;
}

function progressRing(score) {
  const safeScore = Math.max(0, Math.min(100, Math.round(score)));
  return `
    <div class="health-score-ring" style="--score:${safeScore}">
      <strong>${safeScore}</strong>
      <span>/100</span>
    </div>
  `;
}

function smartSummary({ state, sales, todaySales, monthSales, lowStock, openReceivables, hideValues }) {
  const activeProducts = state.products.filter((product) => product.active !== false);
  const monthTotal = monthSales.reduce((sum, sale) => sum + saleTotal(sale), 0);
  const todayTotal = todaySales.reduce((sum, sale) => sum + saleTotal(sale), 0);
  const nearExpiry = activeProducts.filter((product) => {
    const days = daysUntilDate(product.expirationDate);
    return days !== null && days >= 0 && days <= 30;
  });
  const bestProduct = topProducts(state, sales, 1)[0];
  const messages = [];

  if (todaySales.length) messages.push(`Hoje sua loja registrou ${todaySales.length} venda(s), somando ${displayMoney(todayTotal, hideValues)}.`);
  if (monthSales.length) messages.push(`No mês, o faturamento acumulado está em ${displayMoney(monthTotal, hideValues)}.`);
  if (bestProduct) messages.push(`${escapeHtml(bestProduct.name)} é o produto com maior giro no período analisado.`);
  if (lowStock.length) messages.push(`${lowStock.length} produto(s) estão abaixo do estoque mínimo e pedem reposição.`);
  if (nearExpiry.length) messages.push(`${nearExpiry.length} produto(s) estão próximos do vencimento e merecem atenção.`);
  if (openReceivables.length) messages.push(`Há ${openReceivables.length} conta(s) a receber em aberto.`);

  if (!messages.length) {
    messages.push("Seu painel está pronto. Cadastre produtos, registre vendas e acompanhe os indicadores aqui em tempo real.");
  }

  return `
    <section class="premium-panel smart-summary-card">
      <div class="section-head">
        <div>
          <span class="eyebrow">Resumo inteligente</span>
          <h2>O que merece sua atenção agora</h2>
        </div>
        <span class="ai-pill">Análise local</span>
      </div>
      <div class="smart-summary-list">
        ${messages.slice(0, 5).map((message) => `<p>${message}</p>`).join("")}
      </div>
    </section>
  `;
}

function topProducts(state, sales, limit = 5) {
  const totals = new Map();
  sales.forEach((sale) => {
    (sale.items || []).forEach((item) => {
      const current = totals.get(item.productId) || { qty: 0, total: 0 };
      current.qty += saleItemQty(item);
      current.total += Number(item.total || item.price || 0) * Math.max(1, saleItemQty(item));
      totals.set(item.productId, current);
    });
  });

  return [...totals.entries()]
    .map(([productId, data]) => ({
      id: productId,
      name: productName(state, productId),
      qty: data.qty,
      total: data.total,
    }))
    .sort((a, b) => b.qty - a.qty || b.total - a.total)
    .slice(0, limit);
}

function paymentBreakdown(sales) {
  const totals = new Map();
  sales.forEach((sale) => {
    const payment = sale.payment || "Não informado";
    totals.set(payment, (totals.get(payment) || 0) + saleTotal(sale));
  });
  return [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
}

function salesLineChart(series, hideValues) {
  const max = Math.max(...series.map((item) => item.total), 1);
  const points = series
    .map((item, index) => {
      const x = series.length <= 1 ? 0 : (index / (series.length - 1)) * 100;
      const y = 86 - (item.total / max) * 70;
      return `${x},${y}`;
    })
    .join(" ");
  const area = `0,92 ${points} 100,92`;

  return `
    <section class="premium-panel chart-panel chart-panel-wide">
      <div class="section-head">
        <div>
          <span class="eyebrow">Receita</span>
          <h2>Evolução dos últimos 7 dias</h2>
        </div>
        ${icon("chart")}
      </div>
      <svg class="premium-line-chart" viewBox="0 0 100 96" preserveAspectRatio="none" role="img" aria-label="Receita dos últimos 7 dias">
        <polygon points="${area}" fill="rgba(26, 107, 58, 0.12)"></polygon>
        <polyline points="${points}" fill="none" stroke="#1a6b3a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"></polyline>
      </svg>
      <div class="chart-days">
        ${series.map((item) => `<span><b>${item.label}</b><small>${displayMoney(item.total, hideValues)}</small></span>`).join("")}
      </div>
    </section>
  `;
}

function productBars(products) {
  const max = Math.max(...products.map((item) => item.qty), 1);
  return `
    <section class="premium-panel chart-panel">
      <div class="section-head">
        <div>
          <span class="eyebrow">Produtos</span>
          <h2>Mais vendidos</h2>
        </div>
      </div>
      <div class="ranking-bars">
        ${
          products.length
            ? products
                .map(
                  (item) => `
                    <div class="ranking-bar">
                      <span>${escapeHtml(item.name)}</span>
                      <strong>${item.qty}</strong>
                      <i style="width:${Math.max(8, (item.qty / max) * 100)}%"></i>
                    </div>
                  `
                )
                .join("")
            : '<p class="empty-state compact-empty">Sem vendas para montar ranking ainda.</p>'
        }
      </div>
    </section>
  `;
}

function paymentDonut(payments, hideValues) {
  const total = payments.reduce((sum, [, value]) => sum + value, 0);
  const labels = payments
    .map(([name, value]) => `<li><span>${escapeHtml(name)}</span><b>${displayMoney(value, hideValues)}</b></li>`)
    .join("");

  return `
    <section class="premium-panel chart-panel">
      <div class="section-head">
        <div>
          <span class="eyebrow">Pagamentos</span>
          <h2>Formas usadas</h2>
        </div>
      </div>
      <div class="donut-wrap">
        <div class="donut-chart">
          <strong>${payments.length || 0}</strong>
          <small>formas</small>
        </div>
        <ul>${labels || '<li><span>Nenhuma venda</span><b>R$ 0,00</b></li>'}</ul>
      </div>
    </section>
  `;
}

function aiInsightsPanel({ state, sales, lowStock, openReceivables, hideValues }) {
  const activeProducts = state.products.filter((product) => product.active !== false);
  const noSales = activeProducts.filter((product) => productSalesInPeriod(sales, product.id, 60) <= 0).slice(0, 3);
  const receivableTotal = openReceivables.reduce((sum, item) => sum + Number(item.amount), 0);
  const insights = [
    lowStock.length
      ? { title: "Reposição recomendada", text: `${lowStock.length} produto(s) estão abaixo do mínimo. Priorize os itens de maior giro.`, tone: "warning" }
      : { title: "Estoque controlado", text: "Nenhum produto ativo está abaixo do mínimo neste momento.", tone: "success" },
    noSales.length
      ? { title: "Produtos parados", text: `${noSales.map((product) => product.name).join(", ")} não tiveram vendas recentes.`, tone: "warning" }
      : { title: "Giro saudável", text: "Não há produtos parados suficientes para gerar alerta agora.", tone: "success" },
    receivableTotal
      ? { title: "A receber", text: `${displayMoney(receivableTotal, hideValues)} em aberto. Bom momento para fazer cobrança amigável.`, tone: "info" }
      : { title: "Fiado em ordem", text: "Não há valores em aberto no período analisado.", tone: "success" },
  ];

  return `
    <section class="premium-panel">
      <div class="section-head">
        <div>
          <span class="eyebrow">Insights da IA</span>
          <h2>Recomendações automáticas</h2>
          <small class="muted">Análise feita com os dados do próprio ESTOQ.</small>
        </div>
      </div>
      <div class="insight-grid">
        ${insights
          .map(
            (item) => `
              <article class="insight-card ${item.tone}">
                <strong>${item.title}</strong>
                <p>${item.text}</p>
              </article>
            `
          )
          .join("")}
      </div>
    </section>
  `;
}

function recentSalesTable(state, sales, hideValues) {
  const rows = sales
    .slice()
    .sort(byDateDesc)
    .slice(0, 6)
    .map(
      (sale) => `
        <tr>
          <td><strong>${customerName(state, sale.customerId)}</strong><small>${shortDate(sale.date)}</small></td>
          <td>${escapeHtml(sale.payment || "-")}</td>
          <td>${escapeHtml(sale.sellerName || sale.cashierName || "Não informado")}</td>
          <td><b>${displayMoney(sale.total, hideValues)}</b></td>
        </tr>
      `
    )
    .join("");

  return `
    <section class="premium-panel table-panel">
      <div class="section-head">
        <div>
          <span class="eyebrow">Histórico</span>
          <h2>Últimas vendas</h2>
        </div>
        <button class="button soft compact-button" type="button" data-route="/sale">Ver vendas</button>
      </div>
      <div class="premium-table-wrap">
        <table class="premium-table">
          <thead>
            <tr>
              <th>Cliente</th>
              <th>Pagamento</th>
              <th>Responsável</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>${rows || '<tr><td colspan="4">Nenhuma venda registrada ainda.</td></tr>'}</tbody>
        </table>
      </div>
    </section>
  `;
}

function wireDashboard() {
  document.querySelector("[data-dismiss-onboarding]")?.addEventListener("click", () => {
    updateState((state) => {
      state.settings.onboardingDismissed = true;
    });
    toast("Guia inicial ocultado.");
  });

  document.querySelector("[data-toggle-values-local-only]")?.addEventListener("click", (event) => {
    const currentState = loadState();
    const user = currentState.users.find((item) => item.id === currentState.session);
    if (!hasPermission(user, "viewFinancialValues")) {
      toast(`${user?.role === "seller" ? "Vendedor" : "Caixa"} não tem permissão para visualizar valores financeiros.`, "danger");
      return;
    }
    const button = event.currentTarget;
    button.disabled = true;
    const updatedState = updateState((state) => {
      state.settings.hideValues = !Boolean(state.settings.hideValues);
    });
    button.disabled = false;
    button.innerHTML = `${icon("receipt", 16)} ${updatedState.settings.hideValues ? "Mostrar valores" : "Ocultar valores"}`;
    toast("Visualização de valores atualizada.");
  });

  const message = document.querySelector("[data-dashboard-message]");
  if (message) {
    clearInterval(dashboardMessageTimer);
    message.textContent = dashboardMessages[dashboardMessageIndex];
    dashboardMessageTimer = setInterval(() => {
      dashboardMessageIndex = (dashboardMessageIndex + 1) % dashboardMessages.length;
      message.classList.add("changing");
      setTimeout(() => {
        message.textContent = dashboardMessages[dashboardMessageIndex];
        message.classList.remove("changing");
      }, 180);
    }, 4500);
  }

  document.querySelector("[data-refresh-dashboard]")?.addEventListener("click", async () => {
    const button = document.querySelector("[data-refresh-dashboard]");
    const originalHtml = button.innerHTML;
    button.disabled = true;
    button.textContent = "Atualizando...";

    const results = await Promise.all([
      syncProductsFromSupabase({ force: true }),
      syncStockMovementsFromSupabase({ force: true }),
      syncSalesFromSupabase({ force: true }),
      syncFinanceFromSupabase({ force: true }),
    ]);

    button.disabled = false;
    button.innerHTML = originalHtml;

    const error = results.find((result) => result && result.ok === false);
    if (error) {
      toast(error.message || "Não foi possível atualizar o dashboard.", "danger");
      return;
    }

    toast("Dashboard atualizado.");
    window.dispatchEvent(new CustomEvent("state:changed"));
  });
}

function greetingForUser(user) {
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
  return `${greeting}, ${escapeHtml(user?.name || "gestor")}!`;
}

function heroMiniStat(label, value, helper, iconName = "chart") {
  return `
    <article class="dashboard-hero-stat">
      <span>${label}</span>
      <strong>${value}</strong>
      <small>${helper}</small>
      <i>${icon(iconName, 18)}</i>
    </article>
  `;
}

function dashboardMiniStat(label, value, helper, tone = "") {
  return `
    <article class="dashboard-mini-stat ${tone}">
      <span>${label}</span>
      <strong>${value}</strong>
      <small>${helper}</small>
    </article>
  `;
}

function productsNearExpiry(products) {
  return products.filter((product) => {
    const days = daysUntilDate(product.expirationDate);
    return days !== null && days >= 0 && days <= 30;
  });
}

function productsWithoutRecentSales(products, sales) {
  return products.filter((product) => productSalesInPeriod(sales, product.id, 60) <= 0);
}

function dashboardHealthCard({ activeProducts, lowStock, openReceivables, stockValue, sales, hideValues }) {
  const nearExpiry = productsNearExpiry(activeProducts);
  const stoppedProducts = productsWithoutRecentSales(activeProducts, sales);

  return `
    <section class="dashboard-card dashboard-health-card">
      <div class="dashboard-card-title">
        <span>Diagnostico</span>
        <h2>Saude da loja</h2>
        <p>Resumo rapido para saber onde olhar primeiro.</p>
      </div>
      <div class="dashboard-health-grid">
        ${dashboardMiniStat("Estoque baixo", lowStock.length, "Produtos pedindo reposicao", lowStock.length ? "warning" : "")}
        ${dashboardMiniStat("Validade", nearExpiry.length, "Itens vencendo em ate 30 dias", nearExpiry.length ? "warning" : "")}
        ${dashboardMiniStat("Parados", stoppedProducts.length, "Sem venda nos ultimos 60 dias", stoppedProducts.length ? "warning" : "")}
        ${dashboardMiniStat("A receber", openReceivables.length, "Contas pendentes", openReceivables.length ? "info" : "")}
        ${dashboardMiniStat("Capital em estoque", displayMoney(stockValue, hideValues), "Baseado no custo cadastrado", "wide")}
      </div>
    </section>
  `;
}

function dashboardShoppingCard(state, sales) {
  const candidates = state.products
    .filter((product) => product.active !== false)
    .filter((product) => Number(product.stock || 0) <= Number(product.minStock || 0))
    .sort((a, b) => productSalesInPeriod(sales, b.id, 30) - productSalesInPeriod(sales, a.id, 30))
    .slice(0, 4);

  return `
    <section class="dashboard-card dashboard-shopping-card">
      <div class="dashboard-card-title with-action">
        <div>
          <span>Compra inteligente</span>
          <h2>Lista de compras sugerida</h2>
          <p>Baseada em estoque minimo, vendas recentes e validade dos produtos.</p>
        </div>
        <button class="button soft compact-button" type="button" data-route="/suppliers">Fornecedores</button>
      </div>
      ${
        candidates.length
          ? `<div class="dashboard-suggested-list">
              ${candidates
                .map(
                  (product) => `
                    <article>
                      <strong>${escapeHtml(product.name)}</strong>
                      <span>${Number(product.stock || 0)} ${escapeHtml(product.unit || "un")} em estoque</span>
                    </article>
                  `
                )
                .join("")}
            </div>`
          : `<div class="dashboard-empty">
              ${icon("cart", 34)}
              <p>Nenhuma compra urgente sugerida agora.</p>
            </div>`
      }
    </section>
  `;
}

function dashboardSevenDayBars(series, hideValues) {
  const max = Math.max(...series.map((item) => item.total), 1);
  const bestDay = series.reduce((best, item) => (item.total > best.total ? item : best), { label: "-", total: 0 });
  return `
    <section class="dashboard-card dashboard-sales-chart">
      <div class="dashboard-card-title with-action">
        <div>
          <span>Ultimos 7 dias</span>
          <h2>Vendas</h2>
        </div>
        ${icon("chart", 18)}
      </div>
      <div class="dashboard-chart-total">${displayMoney(series.reduce((sum, item) => sum + item.total, 0), hideValues)}</div>
      <div class="dashboard-bar-chart">
        ${series
          .map(
            (item) => `
              <div class="dashboard-day-bar">
                <i style="height:${Math.max(8, Math.round((item.total / max) * 100))}%"></i>
                <span>${item.label}</span>
              </div>
            `
          )
          .join("")}
      </div>
      <small>Melhor dia: ${bestDay.label}</small>
    </section>
  `;
}

function dashboardAlertCard(lowStock) {
  return `
    <section class="dashboard-card dashboard-alert-card">
      <div class="dashboard-card-title">
        <span>Alertas</span>
        <h2>Baixo estoque</h2>
      </div>
      ${
        lowStock.length
          ? `<div class="dashboard-alert-list">
              ${lowStock
                .slice(0, 3)
                .map(
                  (product) => `
                    <article>
                      <strong>${escapeHtml(product.name)}</strong>
                      <span>${escapeHtml(product.category || "Sem categoria")}</span>
                      <b>${Number(product.stock || 0)} ${escapeHtml(product.unit || "un")}</b>
                    </article>
                  `
                )
                .join("")}
            </div>`
          : `<div class="dashboard-alert-empty">${icon("box", 24)} Nenhum produto em alerta.</div>`
      }
    </section>
  `;
}

function dashboardRecentSales(state, sales, hideValues) {
  const rows = sales
    .slice()
    .sort(byDateDesc)
    .slice(0, 4)
    .map(
      (sale) => `
        <article>
          <div>
            <strong>${customerName(state, sale.customerId)}</strong>
            <span>${shortDate(sale.date)} - ${escapeHtml(sale.payment || "Pagamento nao informado")}</span>
          </div>
          <b>${displayMoney(sale.total, hideValues)}</b>
        </article>
      `
    )
    .join("");

  return `
    <section class="dashboard-card dashboard-recent-card">
      <div class="dashboard-card-title">
        <span>Ultimas vendas</span>
        <h2>Clientes atendidos</h2>
      </div>
      ${rows || `<div class="dashboard-empty">${icon("users", 30)}<p>Nenhuma venda registrada ainda.</p></div>`}
    </section>
  `;
}

export function renderDashboard() {
  bindDashboardValuesToggle();

  const state = loadState();
  const user = state.users.find((item) => item.id === state.session);
  const canViewValues = hasPermission(user, "viewFinancialValues");
  const canManageProducts = hasPermission(user, "manageProducts");
  const canManageStock = hasPermission(user, "manageStock");
  const canManageCash = hasPermission(user, "manageCash");
  const canCreateSale = hasPermission(user, "createSale");
  const hideValues = Boolean(state.settings.hideValues || !canViewValues);
  const sales = state.sales
    .filter(validSale)
    .filter((sale) => canViewValues || !sale.sellerId || sale.sellerId === user?.id);
  const todaySales = sales.filter((sale) => isToday(sale.date));
  const todayIncome = state.cashMovements
    .filter((item) => isToday(item.date) && item.type === "entrada")
    .reduce((sum, item) => sum + Number(item.amount), 0);
  const todayExpense = state.cashMovements
    .filter((item) => isToday(item.date) && item.type === "saida")
    .reduce((sum, item) => sum + Number(item.amount), 0);
  const lowStock = state.products.filter((product) => Number(product.stock) <= Number(product.minStock));
  const openReceivables = (state.accountsReceivable || []).filter((item) => item.status === "open");
  const receivableTotal = openReceivables.reduce((sum, item) => sum + Number(item.amount), 0);
  const showReceivables = hasPlanFeature(state, "receivables");
  const recent = [...state.stockMovements].sort(byDateDesc).slice(0, 6);
  const activeProducts = state.products.filter((product) => product.active !== false);
  const monthSales = sales.filter((sale) => monthKey(sale.date) === currentMonthKey());
  const previousMonthSales = sales.filter((sale) => monthKey(sale.date) === previousMonthKey());
  const monthRevenue = monthSales.reduce((sum, sale) => sum + saleTotal(sale), 0);
  const previousMonthRevenue = previousMonthSales.reduce((sum, sale) => sum + saleTotal(sale), 0);
  const monthProfit = monthSales.reduce((sum, sale) => sum + saleTotal(sale) - saleCost(state, sale), 0);
  const todayRevenue = todaySales.reduce((sum, sale) => sum + saleTotal(sale), 0);
  const stockValue = activeProducts.reduce((sum, product) => sum + Number(product.stock || 0) * Number(product.cost || 0), 0);
  const stockSaleValue = activeProducts.reduce((sum, product) => sum + Number(product.stock || 0) * Number(product.price || 0), 0);
  const productsSold = todaySales.flatMap((sale) => sale.items || []).reduce((sum, item) => sum + saleItemQty(item), 0);
  const monthProductsSold = monthSales.flatMap((sale) => sale.items || []).reduce((sum, item) => sum + saleItemQty(item), 0);
  const averageTicket = todaySales.length ? todayRevenue / todaySales.length : 0;
  const paymentData = paymentBreakdown(monthSales.length ? monthSales : sales);
  const topProductsData = topProducts(state, monthSales.length ? monthSales : sales, 5);
  const series7 = daysSeries(sales, 7);
  const values7 = series7.map((item) => item.total);
  const bestDay = series7.reduce((best, item) => (item.total > best.total ? item : best), { label: "-", total: 0 });
  const growth = percentChange(monthRevenue, previousMonthRevenue);
  const healthScore = Math.max(
    35,
    Math.min(100, 100 - lowStock.length * 8 - openReceivables.length * 5 + Math.min(20, todaySales.length * 3) + Math.min(12, activeProducts.length))
  );

  queueMicrotask(wireDashboard);

  return `
    <section class="premium-dashboard dashboard-redesign">
      <header class="dashboard-topbar">
        <div>
          <h1>Inicio</h1>
          <p>Visao geral do seu negocio em tempo real</p>
        </div>
        <div class="dashboard-top-actions">
          <button class="button ghost" type="button" data-toggle-values>${icon("receipt", 16)} ${hideValues ? "Mostrar valores" : "Ocultar valores"}</button>
          <button class="button soft" type="button" data-refresh-dashboard>${icon("swap", 16)} Atualizar</button>
        </div>
      </header>

      <section class="premium-dashboard-hero dashboard-hero-redesign">
        <div class="hero-copy">
          <span class="hero-greeting">${greetingForUser(user)}</span>
          <h2>Tudo sob controle para <span>vender mais.</span></h2>
          <p>Acompanhe vendas, estoque e financas em um so lugar.</p>
        </div>
        <div class="dashboard-hero-metrics">
          ${heroMiniStat("Melhor dia de vendas", bestDay.label, displayMoney(bestDay.total, hideValues), "chart")}
          ${heroMiniStat("Meta do mes", `${Math.min(100, Math.round((monthRevenue / Math.max(previousMonthRevenue || monthRevenue || 1, 1)) * 68))}%`, monthRevenue >= previousMonthRevenue ? "Em crescimento" : "Acompanhe o ritmo", "cash")}
          <div class="dashboard-hero-orb">${icon("swap", 30)}</div>
        </div>
      </section>

      ${onboardingPanel(state, user)}

      <section class="premium-kpi-grid dashboard-kpi-redesign">
        ${kpiCard({ label: "Vendas de hoje", value: displayMoney(todayRevenue, hideValues), helper: `${todaySales.length} vendas registradas`, iconName: "receipt", tone: "success", data: values7 })}
        ${kpiCard({ label: "Saldo do dia", value: displayMoney(todayIncome - todayExpense, hideValues), helper: `${displayMoney(todayIncome, hideValues)} entrando`, iconName: "cash", tone: "success", data: values7 })}
        ${kpiCard({ label: "Estoque baixo", value: lowStock.length, helper: "Produtos pedindo reposicao", iconName: "box", tone: lowStock.length ? "warning" : "success", data: [1, 2, 1, 3, 2, 4, 3] })}
        ${kpiCard({ label: "A receber", value: showReceivables ? displayMoney(receivableTotal, hideValues) : "Plano Pro", helper: showReceivables ? `${openReceivables.length} vendas fiado` : "Recurso premium", iconName: "receipt", tone: receivableTotal ? "info" : "success", data: values7 })}
      </section>

      <section class="premium-quick-actions dashboard-actions-grid">
        ${canCreateSale ? quickAction("/sale", "Vender", "Abrir caixa de venda", "cart", "primary") : ""}
        ${canManageProducts ? quickAction("/products", "Produto", "Cadastrar ou consultar", "box") : ""}
        ${canManageStock ? quickAction("/inventory", "Estoque", "Entrada, saida e alertas", "swap") : ""}
        ${canManageCash ? quickAction("/cash", "Caixa", "Entradas, saidas e saldo", "cash") : ""}
      </section>

      <section class="dashboard-grid-two">
        ${dashboardHealthCard({ activeProducts, lowStock, openReceivables, stockValue, sales, hideValues })}
        ${dashboardShoppingCard(state, sales)}
      </section>

      <section class="dashboard-grid-two compact">
        ${dashboardSevenDayBars(series7, hideValues)}
        ${dashboardAlertCard(lowStock)}
      </section>

      <section class="dashboard-grid-two compact">
        <section class="dashboard-card dashboard-movement-card">
          <div class="dashboard-card-title">
            <span>Movimentos recentes</span>
            <h2>Estoque e vendas</h2>
          </div>
          ${recentMovementCards(state, recent)}
        </section>
        ${dashboardRecentSales(state, sales, hideValues)}
      </section>
    </section>
  `;
}
