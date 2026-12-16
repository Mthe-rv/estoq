import { icon } from "../icons.js";
import { syncReportSnapshotFromSupabase } from "../reportsApi.js";
import { syncSalesFromSupabase } from "../salesApi.js";
import { loadState } from "../store.js";
import { syncTeamFromSupabase } from "../teamApi.js";
import { byDateDesc, customerName, displayMoney, escapeHtml, inPeriod, localDateKey, productName, shortDate, toast } from "../utils.js";

let reportPeriod = "month";
let reportLoading = false;
let customFrom = "";
let customTo = "";

const PERIODS = [
  { id: "day", label: "Hoje" },
  { id: "week", label: "Semana" },
  { id: "month", label: "Mês" },
  { id: "year", label: "Ano" },
  { id: "custom", label: "Personalizado" },
];

function safeDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

function startOfDay(value) {
  const date = safeDate(value);
  date.setHours(0, 0, 0, 0);
  return date;
}

function endOfDay(value) {
  const date = safeDate(value);
  date.setHours(23, 59, 59, 999);
  return date;
}

function addDays(value, days) {
  const date = safeDate(value);
  date.setDate(date.getDate() + days);
  return date;
}

function addMonths(value, months) {
  const date = safeDate(value);
  date.setMonth(date.getMonth() + months);
  return date;
}

function periodRange(period) {
  const now = new Date();
  if (period === "day") return { start: startOfDay(now), end: endOfDay(now) };
  if (period === "week") {
    const start = startOfDay(now);
    start.setDate(now.getDate() - now.getDay());
    return { start, end: endOfDay(now) };
  }
  if (period === "year") return { start: new Date(now.getFullYear(), 0, 1), end: endOfDay(now) };
  if (period === "custom") {
    return {
      start: customFrom ? startOfDay(`${customFrom}T00:00:00`) : addDays(startOfDay(now), -29),
      end: customTo ? endOfDay(`${customTo}T00:00:00`) : endOfDay(now),
    };
  }
  return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: endOfDay(now) };
}

function previousRange(range) {
  const days = Math.max(1, Math.ceil((range.end - range.start) / (24 * 60 * 60 * 1000)));
  const end = addDays(startOfDay(range.start), -1);
  return { start: addDays(startOfDay(range.start), -days), end: endOfDay(end) };
}

function isSaleValid(sale) {
  return !["refunded", "canceled"].includes(sale.status);
}

function saleInRange(sale, range) {
  const date = safeDate(sale.date);
  return date >= range.start && date <= range.end;
}

function daysInRange(range) {
  return Math.max(1, Math.ceil((endOfDay(range.end) - startOfDay(range.start)) / (24 * 60 * 60 * 1000)));
}

function periodLabel(period) {
  return { day: "hoje", week: "semana", month: "mês", year: "ano", custom: "período" }[period] || "mês";
}

function reportChartTitle(period) {
  return {
    day: "Receita por faixa de hora",
    week: "Receita por dia da semana",
    month: "Receita por semana do mes",
    year: "Receita por mes",
    custom: "Receita no periodo selecionado",
  }[period] || "Receita por periodo";
}

function paymentLabel(value) {
  const raw = String(value || "Não informado");
  const normalized = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (normalized.includes("pix")) return "Pix";
  if (normalized.includes("dinheiro")) return "Dinheiro";
  if (normalized.includes("debito")) return "Débito";
  if (normalized.includes("credito")) return "Crédito";
  if (normalized.includes("fiado")) return "Fiado";
  return raw;
}

function saleCost(state, sale) {
  return (sale.items || []).reduce((sum, item) => {
    const product = state.products.find((entry) => entry.id === item.productId);
    return sum + Number(item.cost ?? product?.cost ?? 0) * Number(item.qty || 0);
  }, 0);
}

function sellerName(state, sellerId) {
  if (!sellerId) return "Não informado";
  return escapeHtml(state.users.find((user) => user.id === sellerId)?.name || "Vendedor removido");
}

function sellerRate(state, sellerId) {
  return Number(state.users.find((user) => user.id === sellerId)?.commissionRate || 0);
}

function summarizeSales(state, sales) {
  const paidSales = sales.filter((sale) => sale.status !== "pending");
  const gross = sales.reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  const received = paidSales.reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  const cost = sales.reduce((sum, sale) => sum + saleCost(state, sale), 0);
  const commissionTotal = sales.reduce((sum, sale) => sum + Number(sale.sellerCommissionAmount || 0), 0);
  const unitsSold = sales.reduce(
    (sum, sale) => sum + (sale.items || []).reduce((itemSum, item) => itemSum + Number(item.qty || 0), 0),
    0
  );

  return {
    gross,
    received,
    cost,
    profit: gross - cost,
    commissionTotal,
    netProfit: gross - cost - commissionTotal,
    averageTicket: sales.length ? gross / sales.length : 0,
    unitsSold,
    salesCount: sales.length,
    margin: gross > 0 ? Math.round(((gross - cost) / gross) * 100) : 0,
  };
}

function localSnapshot(state) {
  const range = periodRange(reportPeriod);
  const previous = previousRange(range);
  const sales = state.sales.filter((sale) => isSaleValid(sale) && (reportPeriod === "custom" ? saleInRange(sale, range) : inPeriod(sale.date, reportPeriod)));
  const previousSales = state.sales.filter((sale) => isSaleValid(sale) && saleInRange(sale, previous));
  const summary = summarizeSales(state, sales);
  const previousSummary = summarizeSales(state, previousSales);
  const pending = (state.accountsReceivable || [])
    .filter((item) => item.status === "open" && (reportPeriod === "custom" ? saleInRange(item, range) : inPeriod(item.date, reportPeriod)))
    .reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const stockCost = state.products.reduce((sum, product) => sum + Number(product.cost || 0) * Number(product.stock || 0), 0);
  const stockSaleValue = state.products.reduce((sum, product) => sum + Number(product.price || 0) * Number(product.stock || 0), 0);
  const lowStock = state.products.filter((product) => Number(product.stock || 0) <= Number(product.minStock || 0));
  const topProducts = new Map();
  const payments = new Map();
  const sellers = new Map();

  sales.forEach((sale) => {
    (sale.items || []).forEach((item) => {
      const row = topProducts.get(item.productId) || { productId: item.productId, productName: productName(state, item.productId), qty: 0, total: 0 };
      row.qty += Number(item.qty || 0);
      row.total += Number(item.qty || 0) * Number(item.price || 0);
      topProducts.set(item.productId, row);
    });

    const method = paymentLabel(sale.payment);
    const payment = payments.get(method) || { payment: method, count: 0, total: 0 };
    payment.count += 1;
    payment.total += Number(sale.total || 0);
    payments.set(method, payment);

    if (sale.sellerId) {
      const sellerId = sale.sellerId;
      const seller = sellers.get(sellerId) || {
        sellerId,
        sellerName: sellerName(state, sellerId),
        initials: sellerName(state, sellerId).slice(0, 2).toUpperCase(),
        commissionRate: sellerRate(state, sellerId),
        count: 0,
        total: 0,
        commission: 0,
        lastSale: sale.date,
      };
      seller.count += 1;
      seller.total += Number(sale.total || 0);
      seller.commission += Number(sale.sellerCommissionAmount || 0);
      if (new Date(sale.date) > new Date(seller.lastSale)) seller.lastSale = sale.date;
      sellers.set(sellerId, seller);
    }
  });

  return {
    period: reportPeriod,
    range,
    previousMetrics: previousSummary,
    metrics: {
      ...summary,
      pending,
      stockCost,
      stockSaleValue,
      lowStockCount: lowStock.length,
      productsCount: state.products.length,
    },
    topProducts: Array.from(topProducts.values()).sort((a, b) => b.qty - a.qty).slice(0, 8),
    payments: Array.from(payments.values()).sort((a, b) => b.total - a.total),
    sellers: Array.from(sellers.values()).sort((a, b) => b.total - a.total),
    sales: sales.slice().sort(byDateDesc).slice(0, 12).map((sale) => ({
      id: sale.id,
      date: sale.date,
      customerName: customerName(state, sale.customerId),
      productName: productName(state, sale.items?.[0]?.productId),
      payment: paymentLabel(sale.payment),
      sellerName: sellerName(state, sale.sellerId),
      sellerCommissionAmount: Number(sale.sellerCommissionAmount || 0),
      status: sale.status,
      total: sale.total,
    })),
    lowStock: lowStock.slice(0, 12).map((product) => ({
      id: product.id,
      name: product.name,
      category: product.category,
      stock: product.stock,
      minStock: product.minStock,
      value: Number(product.cost || 0) * Number(product.stock || 0),
    })),
    revenueSeries: seriesByDay(state, 7),
    monthlySeries: seriesByMonth(state, 6),
  };
}

function currentSnapshot(state) {
  const local = localSnapshot(state);
  if (reportPeriod === "custom" || state.reportSnapshot?.period !== reportPeriod) return local;
  return {
    ...state.reportSnapshot,
    range: local.range,
    previousMetrics: local.previousMetrics,
    metrics: {
      ...(state.reportSnapshot.metrics || {}),
      ...local.metrics,
    },
    topProducts: local.topProducts,
    payments: local.payments,
    sellers: local.sellers,
    sales: local.sales,
    lowStock: local.lowStock,
    revenueSeries: local.revenueSeries,
    monthlySeries: local.monthlySeries,
  };
}

function seriesByDay(state, days = 7) {
  const today = startOfDay(new Date());
  return Array.from({ length: days }, (_, index) => {
    const date = addDays(today, index - (days - 1));
    const key = localDateKey(date);
    const sales = state.sales.filter((sale) => isSaleValid(sale) && localDateKey(sale.date) === key);
    return {
      label: key.slice(5).replace("-", "/"),
      value: sales.reduce((sum, sale) => sum + Number(sale.total || 0), 0),
    };
  });
}

function seriesByMonth(state, months = 6) {
  const now = new Date();
  return Array.from({ length: months }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - (months - 1 - index), 1);
    const month = date.getMonth();
    const year = date.getFullYear();
    const sales = state.sales.filter((sale) => {
      const saleDate = safeDate(sale.date);
      return isSaleValid(sale) && saleDate.getFullYear() === year && saleDate.getMonth() === month;
    });
    const revenue = sales.reduce((sum, sale) => sum + Number(sale.total || 0), 0);
    const cost = sales.reduce((sum, sale) => sum + saleCost(state, sale), 0);
    return {
      label: new Intl.DateTimeFormat("pt-BR", { month: "short" }).format(date).replace(".", ""),
      revenue,
      profit: revenue - cost,
    };
  });
}

function bucketTotal(state, range) {
  const sales = state.sales.filter((sale) => isSaleValid(sale) && saleInRange(sale, range));
  const revenue = sales.reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  const cost = sales.reduce((sum, sale) => sum + saleCost(state, sale), 0);
  return { value: revenue, revenue, profit: revenue - cost };
}

function seriesBuckets(range, period) {
  const start = startOfDay(range.start);
  const end = endOfDay(range.end);

  if (period === "day") {
    return Array.from({ length: 6 }, (_, index) => {
      const bucketStart = new Date(start);
      bucketStart.setHours(index * 4, 0, 0, 0);
      const bucketEnd = new Date(start);
      bucketEnd.setHours(index * 4 + 3, 59, 59, 999);
      return { label: `${String(index * 4).padStart(2, "0")}h`, start: bucketStart, end: bucketEnd };
    });
  }

  if (period === "year") {
    return Array.from({ length: 12 }, (_, index) => {
      const bucketStart = new Date(start.getFullYear(), index, 1);
      const bucketEnd = endOfDay(new Date(start.getFullYear(), index + 1, 0));
      return {
        label: new Intl.DateTimeFormat("pt-BR", { month: "short" }).format(bucketStart).replace(".", ""),
        start: bucketStart,
        end: bucketEnd,
      };
    });
  }

  const totalDays = daysInRange(range);
  const useMonthly = period === "custom" && totalDays > 90;
  const stepDays = period === "month" || (period === "custom" && totalDays > 14) ? 7 : 1;

  if (useMonthly) {
    const buckets = [];
    let current = new Date(start.getFullYear(), start.getMonth(), 1);
    while (current <= end) {
      const bucketStart = current < start ? new Date(start) : new Date(current);
      const bucketEndRaw = endOfDay(new Date(current.getFullYear(), current.getMonth() + 1, 0));
      const bucketEnd = bucketEndRaw > end ? new Date(end) : bucketEndRaw;
      buckets.push({
        label: new Intl.DateTimeFormat("pt-BR", { month: "short" }).format(current).replace(".", ""),
        start: bucketStart,
        end: bucketEnd,
      });
      current = addMonths(current, 1);
    }
    return buckets;
  }

  const buckets = [];
  for (let current = new Date(start); current <= end; current = addDays(current, stepDays)) {
    const bucketStart = new Date(current);
    const bucketEnd = endOfDay(addDays(current, stepDays - 1));
    const safeEnd = bucketEnd > end ? new Date(end) : bucketEnd;
    const label = stepDays === 1 ? localDateKey(bucketStart).slice(5).replace("-", "/") : `${bucketStart.getDate()}-${safeEnd.getDate()}`;
    buckets.push({ label, start: bucketStart, end: safeEnd });
  }
  return buckets;
}

function revenueSeriesForPeriod(state, range, period) {
  return seriesBuckets(range, period).map((bucket) => ({
    label: bucket.label,
    value: bucketTotal(state, bucket).value,
  }));
}

function resultSeriesForPeriod(state, range, period) {
  return seriesBuckets(range, period).map((bucket) => {
    const totals = bucketTotal(state, bucket);
    return {
      label: bucket.label,
      revenue: totals.revenue,
      profit: totals.profit,
    };
  });
}

function percentChange(current, previous) {
  const currentValue = Number(current || 0);
  const previousValue = Number(previous || 0);
  if (!previousValue && currentValue) return 100;
  if (!previousValue) return 0;
  return Math.round(((currentValue - previousValue) / Math.abs(previousValue)) * 100);
}

function trendText(current, previous) {
  const change = percentChange(current, previous);
  if (!change) return "Sem variação no período anterior";
  return `${change > 0 ? "+" : ""}${change}% vs. período anterior`;
}

function pointsFor(values, width = 110, height = 34) {
  const max = Math.max(...values, 1);
  const step = values.length > 1 ? width / (values.length - 1) : width;
  return values
    .map((value, index) => {
      const x = index * step;
      const y = height - (Number(value || 0) / max) * (height - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

function sparkline(values) {
  return `
    <svg class="report-sparkline" viewBox="0 0 110 34" preserveAspectRatio="none" aria-hidden="true">
      <polyline points="${pointsFor(values)}" fill="none" stroke="#16A34A" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"></polyline>
    </svg>
  `;
}

function compactMoney(value, hideFinancialValues = false) {
  if (hideFinancialValues) return displayMoney(value, true);
  const amount = Number(value || 0);
  if (Math.abs(amount) >= 1000) return `R$ ${(amount / 1000).toFixed(amount >= 10000 ? 0 : 1).replace(".", ",")} mil`;
  return displayMoney(amount, false);
}

function areaChart(series, hideFinancialValues = false) {
  const rows = series.length ? series : [{ label: "-", value: 0 }];
  const max = Math.max(...rows.map((row) => Number(row.value || 0)), 1);
  const total = rows.reduce((sum, row) => sum + Number(row.value || 0), 0);
  const best = rows.reduce((winner, row) => (Number(row.value || 0) > Number(winner.value || 0) ? row : winner), rows[0]);
  return `
    <div class="report-chart-frame report-dynamic-chart">
      <div class="report-chart-summary">
        <article><span>Total</span><strong>${displayMoney(total, hideFinancialValues)}</strong></article>
        <article><span>Melhor dia</span><strong>${escapeHtml(best.label)}</strong><small>${displayMoney(best.value, hideFinancialValues)}</small></article>
      </div>
      <div class="report-value-columns">
        ${rows
          .map((row) => {
            const height = Math.max(10, (Number(row.value || 0) / max) * 100);
            return `
              <article class="report-value-column">
                <strong>${compactMoney(row.value, hideFinancialValues)}</strong>
                <div><i style="height:${height}%"></i></div>
                <span>${escapeHtml(row.label)}</span>
              </article>
            `;
          })
          .join("")}
      </div>
    </div>
  `;
}

function dualAreaChart(series, hideFinancialValues = false) {
  const rows = series.length ? series : [{ label: "-", revenue: 0, profit: 0 }];
  const max = Math.max(...rows.flatMap((row) => [Number(row.revenue || 0), Math.max(0, Number(row.profit || 0))]), 1);
  return `
    <div class="report-chart-frame report-dynamic-chart">
      <div class="report-legend">
        <span><i class="legend-dot revenue"></i>Receita</span>
        <span><i class="legend-dot profit"></i>Lucro</span>
      </div>
      <div class="report-dual-bars">
        ${rows
          .map((row) => {
            const revenueWidth = Math.max(3, (Number(row.revenue || 0) / max) * 100);
            const profitWidth = Math.max(3, (Math.max(0, Number(row.profit || 0)) / max) * 100);
            return `
              <article>
                <div class="report-dual-label">
                  <strong>${escapeHtml(row.label)}</strong>
                  <span>${displayMoney(row.revenue, hideFinancialValues)} / ${displayMoney(row.profit, hideFinancialValues)}</span>
                </div>
                <div class="report-dual-track revenue"><i style="width:${revenueWidth}%"></i></div>
                <div class="report-dual-track profit"><i style="width:${profitWidth}%"></i></div>
              </article>
            `;
          })
          .join("")}
      </div>
    </div>
  `;
}

function barChart(rows, hideFinancialValues = false) {
  const max = Math.max(...rows.map((row) => row.qty), 1);
  return `
    <div class="report-bar-chart report-ranking-chart">
      ${
        rows.length
          ? rows
              .slice(0, 6)
              .map(
                (row) => `
                  <article class="report-ranking-row" title="${escapeHtml(row.productName)}">
                    <div>
                      <strong>${escapeHtml(row.productName)}</strong>
                      <small>${Number(row.qty || 0)} un. vendidas - ${displayMoney(row.total, hideFinancialValues)}</small>
                    </div>
                    <span>${Number(row.qty || 0)}</span>
                    <i style="width:${Math.max(6, (Number(row.qty || 0) / max) * 100)}%"></i>
                  </article>
                `
              )
              .join("")
          : '<div class="report-empty-inline">Sem produtos vendidos.</div>'
      }
    </div>
  `;
}

function donutChart(payments, total, hideFinancialValues = false) {
  let current = 0;
  const colors = ["#16A34A", "#0f766e", "#2563eb", "#f59e0b", "#64748b"];
  const slices = payments.map((row, index) => {
    const start = current;
    const end = total ? current + (Number(row.total || 0) / total) * 100 : current;
    current = end;
    return `${colors[index % colors.length]} ${start}% ${end}%`;
  });

  return `
    <div class="payment-donut-wrap">
      <div class="payment-donut" style="background: conic-gradient(${slices.join(", ") || "#e2e8f0 0% 100%"});">
        <span>${payments.length || 0}</span>
        <small>formas</small>
      </div>
      <div class="payment-legend-list">
        ${
          payments.length
            ? payments
                .slice(0, 5)
                .map(
                  (row, index) => `
                    <div>
                      <span><i style="background:${colors[index % colors.length]}"></i>${escapeHtml(row.payment)}</span>
                      <strong>${displayMoney(row.total, hideFinancialValues)}</strong>
                    </div>
                  `
                )
                .join("")
            : '<p class="muted-copy">Sem pagamentos no período.</p>'
        }
      </div>
    </div>
  `;
}

function paymentBreakdownChart(payments, total, hideFinancialValues = false) {
  let current = 0;
  const colors = ["#16A34A", "#0f766e", "#2563eb", "#f59e0b", "#64748b"];
  const slices = payments.map((row, index) => {
    const start = current;
    const end = total ? current + (Number(row.total || 0) / total) * 100 : current;
    current = end;
    return `${colors[index % colors.length]} ${start}% ${end}%`;
  });

  return `
    <div class="payment-donut-wrap payment-breakdown-chart">
      <div class="payment-donut" style="background: conic-gradient(${slices.join(", ") || "#e2e8f0 0% 100%"});">
        <span>${displayMoney(total, hideFinancialValues)}</span>
        <small>${payments.length || 0} forma(s)</small>
      </div>
      <div class="payment-legend-list">
        ${
          payments.length
            ? payments
                .slice(0, 5)
                .map((row, index) => {
                  const percent = total ? Math.round((Number(row.total || 0) / total) * 100) : 0;
                  return `
                    <div class="payment-breakdown-row">
                      <span><i style="background:${colors[index % colors.length]}"></i>${escapeHtml(row.payment)}</span>
                      <strong>${displayMoney(row.total, hideFinancialValues)}</strong>
                      <small>${percent}% - ${Number(row.count || 0)} venda(s)</small>
                      <b style="width:${Math.max(4, percent)}%"></b>
                    </div>
                  `;
                })
                .join("")
            : '<p class="muted-copy">Sem pagamentos no periodo.</p>'
        }
      </div>
    </div>
  `;
}

function kpiCard({ title, value, helper, trend, iconName, tone = "", major = false, values = [] }) {
  return `
    <article class="executive-kpi ${major ? "major" : ""} ${tone}">
      <div class="kpi-topline">
        <span class="kpi-icon">${icon(iconName, 18)}</span>
        <span>${title}</span>
      </div>
      <strong>${value}</strong>
      <p>${helper}</p>
      <div class="kpi-footer">
        <small class="${String(trend).startsWith("+") ? "positive" : String(trend).startsWith("-") ? "negative" : ""}">${trend}</small>
        ${sparkline(values.length ? values : [0, 1, 0, 2, 1, 3])}
      </div>
    </article>
  `;
}

function statusBadge(status) {
  if (status === "pending") return '<span class="status-pill warning">Fiado</span>';
  if (status === "canceled") return '<span class="status-pill danger">Cancelado</span>';
  return '<span class="status-pill success">Pago</span>';
}

async function refreshReport(force = false) {
  if (reportLoading) return;
  reportLoading = true;
  const calls = [syncSalesFromSupabase({ force }), syncTeamFromSupabase({ force })];
  if (reportPeriod !== "custom") calls.unshift(syncReportSnapshotFromSupabase({ period: reportPeriod, force }));
  const [result] = await Promise.all(calls);
  reportLoading = false;
  if (!result?.ok && result?.message) {
    toast(result.message, "danger");
    return;
  }
  window.dispatchEvent(new CustomEvent("state:changed"));
}

function wireReports() {
  document.querySelectorAll("[data-report-period]").forEach((button) => {
    button.addEventListener("click", () => {
      reportPeriod = button.dataset.reportPeriod;
      window.dispatchEvent(new CustomEvent("state:changed"));
      refreshReport(true);
    });
  });

  document.querySelector("[data-report-custom-from]")?.addEventListener("change", (event) => {
    customFrom = event.target.value;
    reportPeriod = "custom";
    window.dispatchEvent(new CustomEvent("state:changed"));
  });

  document.querySelector("[data-report-custom-to]")?.addEventListener("change", (event) => {
    customTo = event.target.value;
    reportPeriod = "custom";
    window.dispatchEvent(new CustomEvent("state:changed"));
  });

  document.querySelector("[data-refresh-reports]")?.addEventListener("click", () => refreshReport(true));

  const state = loadState();
  if (reportPeriod !== "custom" && state.reportSnapshot?.period !== reportPeriod) refreshReport(false);
}

export function renderReports() {
  const state = loadState();
  const hideFinancialValues = Boolean(state.settings.hideValues);
  const snapshot = currentSnapshot(state);
  const metrics = snapshot.metrics || {};
  const previous = snapshot.previousMetrics || {};
  const sparkValues = (snapshot.revenueSeries || []).map((row) => row.value);
  const rangeText = `${snapshot.range.start.toLocaleDateString("pt-BR")} até ${snapshot.range.end.toLocaleDateString("pt-BR")}`;
  queueMicrotask(wireReports);

  return `
    <div class="reports-executive">
      <section class="reports-hero-panel">
        <div>
          <span class="eyebrow">Visão executiva</span>
          <h2>Relatórios</h2>
          <p>Veja indicadores completos do seu negócio, acompanhe vendas, lucro, estoque, caixa e desempenho da equipe em um só lugar.</p>
        </div>
        <div class="reports-hero-actions">
          <button class="button soft" type="button" data-refresh-reports>${reportLoading ? "Atualizando..." : `${icon("swap", 18)} Atualizar`}</button>
          <div class="executive-periods" aria-label="Filtros de período">
            ${PERIODS.map((period) => `<button class="${reportPeriod === period.id ? "active" : ""}" data-report-period="${period.id}">${period.label}</button>`).join("")}
          </div>
        </div>
      </section>

      <section class="custom-report-range ${reportPeriod === "custom" ? "show" : ""}" style="${reportPeriod === "custom" ? "" : "display:none"}">
        <label>De <input type="date" value="${customFrom}" data-report-custom-from></label>
        <label>Até <input type="date" value="${customTo}" data-report-custom-to></label>
        <span>Período analisado: ${rangeText}</span>
      </section>

      <section class="executive-kpi-grid">
        ${kpiCard({
          title: "Receita",
          value: displayMoney(metrics.gross, hideFinancialValues),
          helper: `${metrics.salesCount || 0} venda(s) no ${periodLabel(reportPeriod)}`,
          trend: trendText(metrics.gross, previous.gross),
          iconName: "cash",
          tone: "green",
          major: true,
          values: sparkValues,
        })}
        ${kpiCard({
          title: "Lucro",
          value: displayMoney(metrics.profit, hideFinancialValues),
          helper: `${Number(metrics.margin || 0)}% de margem bruta`,
          trend: trendText(metrics.profit, previous.profit),
          iconName: "chart",
          tone: Number(metrics.profit || 0) >= 0 ? "green" : "amber",
          major: true,
          values: (snapshot.monthlySeries || []).map((row) => row.profit),
        })}
        ${kpiCard({
          title: "A receber",
          value: displayMoney(metrics.pending, hideFinancialValues),
          helper: "Valores em aberto de vendas fiado",
          trend: Number(metrics.pending || 0) ? "Acompanhar recebimento" : "Sem pendências no período",
          iconName: "receipt",
          tone: Number(metrics.pending || 0) ? "amber" : "green",
          major: true,
          values: [0, Number(metrics.pending || 0), Number(metrics.pending || 0) / 2, Number(metrics.pending || 0)],
        })}
        ${kpiCard({
          title: "Ticket médio",
          value: displayMoney(metrics.averageTicket, hideFinancialValues),
          helper: "Valor médio por venda",
          trend: trendText(metrics.averageTicket, previous.averageTicket),
          iconName: "cart",
          tone: "",
          major: true,
          values: sparkValues,
        })}
      </section>

      <section class="executive-kpi-grid compact">
        ${kpiCard({ title: "Produtos vendidos", value: Number(metrics.unitsSold || 0), helper: "Itens movimentados por venda", trend: trendText(metrics.unitsSold, previous.unitsSold), iconName: "box", values: sparkValues })}
        ${kpiCard({ title: "Capital parado", value: displayMoney(metrics.stockCost, hideFinancialValues), helper: "Custo estimado do estoque", trend: "Baseado no custo cadastrado", iconName: "cash", tone: "amber", values: [metrics.stockCost / 3, metrics.stockCost / 2, metrics.stockCost] })}
        ${kpiCard({ title: "Produtos em estoque", value: Number(metrics.productsCount || 0), helper: "Produtos cadastrados", trend: "Catálogo atual", iconName: "box", tone: "green", values: [1, 2, Number(metrics.productsCount || 0)] })}
        ${kpiCard({ title: "Estoque baixo", value: Number(metrics.lowStockCount || 0), helper: "Produtos pedindo reposição", trend: Number(metrics.lowStockCount || 0) ? "Precisa de atenção" : "Estoque saudável", iconName: "chart", tone: Number(metrics.lowStockCount || 0) ? "amber" : "green", values: [0, Number(metrics.lowStockCount || 0), 1] })}
      </section>

      <section class="executive-report-grid">
        <article class="executive-report-card span-2">
          <div class="executive-card-head">
            <div>
              <span class="eyebrow">Receita</span>
              <h3>Evolução dos últimos 7 dias</h3>
            </div>
            <strong>${displayMoney((snapshot.revenueSeries || []).reduce((sum, row) => sum + row.value, 0), hideFinancialValues)}</strong>
          </div>
          ${areaChart(snapshot.revenueSeries || [], hideFinancialValues)}
        </article>

        <article class="executive-report-card">
          <div class="executive-card-head">
            <div>
              <span class="eyebrow">Produtos</span>
              <h3>Mais vendidos</h3>
            </div>
          </div>
          ${barChart(snapshot.topProducts || [], hideFinancialValues)}
        </article>

        <article class="executive-report-card">
          <div class="executive-card-head">
            <div>
              <span class="eyebrow">Pagamentos</span>
              <h3>Formas de pagamento</h3>
            </div>
          </div>
          ${paymentBreakdownChart(snapshot.payments || [], metrics.gross, hideFinancialValues)}
        </article>

        <article class="executive-report-card span-2">
          <div class="executive-card-head">
            <div>
              <span class="eyebrow">Resultado</span>
              <h3>Lucro x receita</h3>
            </div>
            <strong>${displayMoney(metrics.netProfit, hideFinancialValues)}</strong>
          </div>
          ${dualAreaChart(snapshot.monthlySeries || [], hideFinancialValues)}
        </article>
      </section>

      <section class="executive-report-grid">
        <article class="executive-report-card">
          <div class="executive-card-head">
            <div>
              <span class="eyebrow">Estoque</span>
              <h3>Alertas de reposição</h3>
            </div>
          </div>
          <div class="premium-table-wrap">
            <table class="premium-table">
              <thead><tr><th>Produto</th><th>Atual</th><th>Status</th></tr></thead>
              <tbody>
                ${(snapshot.lowStock || [])
                  .map(
                    (product) => `
                      <tr>
                        <td><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.category || "Geral")}</small></td>
                        <td>${Number(product.stock || 0)} / mín. ${Number(product.minStock || 0)}</td>
                        <td><span class="status-pill warning">Repor</span></td>
                      </tr>
                    `
                  )
                  .join("") || '<tr><td colspan="3">Nenhum produto em alerta.</td></tr>'}
              </tbody>
            </table>
          </div>
        </article>

        <article class="executive-report-card">
          <div class="executive-card-head">
            <div>
              <span class="eyebrow">Equipe</span>
              <h3>Ranking de vendedores</h3>
            </div>
          </div>
          <div class="seller-ranking-list">
            ${(snapshot.sellers || [])
              .map((seller, index) => {
                const goal = Math.max(Number(state.settings?.sellerGoal || 5000), Number(seller.total || 0), 1);
                const progress = Math.min(100, Math.round((Number(seller.total || 0) / goal) * 100));
                return `
                  <div class="seller-rank-row">
                    <span class="seller-avatar">${escapeHtml(seller.initials || `#${index + 1}`)}</span>
                    <div>
                      <strong>${seller.sellerName}</strong>
                      <small>${Number(seller.count || 0)} venda(s) · comissão ${displayMoney(seller.commission, hideFinancialValues)}</small>
                      <span class="progress-track"><i style="width:${progress}%"></i></span>
                    </div>
                    <b>${displayMoney(seller.total, hideFinancialValues)}</b>
                  </div>
                `;
              })
              .join("") || '<p class="muted-copy">Nenhuma venda com vendedor no período.</p>'}
          </div>
        </article>
      </section>

      <section class="executive-report-card">
        <div class="executive-card-head">
          <div>
            <span class="eyebrow">Vendas</span>
            <h3>Últimas vendas analisadas</h3>
          </div>
        </div>
        <div class="premium-table-wrap">
          <table class="premium-table">
            <thead><tr><th>Data</th><th>Cliente</th><th>Produto</th><th>Pagamento</th><th>Vendedor</th><th>Status</th><th>Total</th></tr></thead>
            <tbody>
              ${(snapshot.sales || [])
                .map(
                  (sale) => `
                    <tr>
                      <td>${shortDate(sale.date)}</td>
                      <td>${sale.customerName || "Cliente avulso"}</td>
                      <td>${sale.productName || "Produto removido"}</td>
                      <td>${escapeHtml(sale.payment || "Não informado")}</td>
                      <td>${sale.sellerName || "Não informado"}${Number(sale.sellerCommissionAmount || 0) ? `<small>${displayMoney(sale.sellerCommissionAmount, hideFinancialValues)}</small>` : ""}</td>
                      <td>${statusBadge(sale.status)}</td>
                      <td><strong>${displayMoney(sale.total, hideFinancialValues)}</strong></td>
                    </tr>
                  `
                )
                .join("") || '<tr><td colspan="7">Sem vendas no período.</td></tr>'}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `;
}
