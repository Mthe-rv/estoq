import { icon } from "../icons.js";
import { openScanner } from "../scanner.js";
import { findProductByBarcodeInSupabase } from "../productsApi.js";
import { registerSaleCartInSupabase, reverseSaleInSupabase } from "../salesApi.js";
import { loadState } from "../store.js";
import { bindTouchAction, byDateDesc, customerName, displayMoney, effectiveProductPrice, escapeHtml, formData, hasPermission, hasPlanFeature, inPeriod, money, normalize, parseMoneyInput, productDiscountPercent, productName, shortDate, toast } from "../utils.js";

let saleSelectedProduct = "";
let saleCart = [];
let pendingSale = null;
let salePeriod = "day";
let saleQuery = "";

function inSalePeriod(value, period) {
  if (period === "fortnight") {
    const date = new Date(value);
    const now = new Date();
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(now.getDate() - 14);
    return date >= start && date <= now;
  }
  return inPeriod(value, period);
}

function saleSellerName(state, sellerId) {
  if (!sellerId) return "Não informado";
  return escapeHtml(state.users.find((user) => user.id === sellerId)?.name || "Vendedor removido");
}

function saleItemsFromCart(data) {
  const state = loadState();
  return saleCart.map((item) => {
    const product = state.products.find((productItem) => productItem.id === item.productId);
    return { ...item, price: effectiveProductPrice(product) };
  });
}

function cartTotal(state, items = saleCart) {
  return items.reduce((sum, item) => {
    const product = state.products.find((productItem) => productItem.id === item.productId);
    return sum + Number(effectiveProductPrice(product)) * Number(item.qty || 0);
  }, 0);
}

function saleDiscountFromData(data, subtotal) {
  const percent = Math.min(100, Math.max(0, parseMoneyInput(data?.discountAmount)));
  return Math.min((Math.max(0, Number(subtotal || 0)) * percent) / 100, Math.max(0, Number(subtotal || 0)));
}

function saleNetTotal(state, items, data) {
  const subtotal = cartTotal(state, items);
  return Math.max(0, subtotal - saleDiscountFromData(data, subtotal));
}

function productUnit(product) {
  return escapeHtml(product?.unit || "un");
}

function saleProductSummary(state, sale) {
  const items = sale.items || [];
  if (!items.length) return "Sem produtos";
  if (items.length === 1) return productName(state, items[0].productId);
  return `${productName(state, items[0].productId)} + ${items.length - 1} item(ns)`;
}

function saleStatusText(status) {
  if (status === "refunded") return "Estornada";
  if (status === "canceled") return "Cancelada";
  if (status === "pending") return "A receber";
  return "Concluída";
}

function saleStatusTone(status) {
  if (["refunded", "canceled"].includes(status)) return "warning";
  if (status === "pending") return "danger";
  return "success";
}

function hideSaleFinancialValues(state) {
  const user = state.users.find((item) => item.id === state.session);
  return Boolean(state.settings.hideValues || !hasPermission(user, "viewFinancialValues"));
}

function saleHistoryCards(state, sales, hideFinancialValues) {
  const cards = sales
    .map(
      (sale) => `
        <article class="sale-history-card">
          <div class="sale-history-main">
            <div>
              <strong>${customerName(state, sale.customerId)}</strong>
              <small>${shortDate(sale.date)} - ${saleProductSummary(state, sale)}</small>
            </div>
            <div class="sale-history-value">
              <b>${displayMoney(sale.total, hideFinancialValues)}</b>
              <span class="badge ${saleStatusTone(sale.status)}">${saleStatusText(sale.status)}</span>
            </div>
          </div>
          <div class="sale-history-meta">
            <span><b>Pagamento</b>${escapeHtml(sale.payment)}</span>
            <span><b>Vendedor</b>${saleSellerName(state, sale.sellerId)}</span>
            ${sale.sellerCommissionAmount ? `<span><b>Comissão</b>${displayMoney(sale.sellerCommissionAmount, hideFinancialValues)}</span>` : ""}
          </div>
          <button class="button soft wide sale-history-action" data-sale-actions="${sale.id}" type="button">${icon("settings", 18)} Ações da venda</button>
        </article>
      `
    )
    .join("");

  return cards || `
    <div class="empty-state sale-empty-state">
      <strong>Nenhuma venda encontrada.</strong>
      <span>Ajuste o filtro ou registre uma nova venda.</span>
    </div>
  `;
}

function saleReceiptNumber(saleId = "") {
  return saleId ? saleId.slice(0, 8).toUpperCase() : "LOCAL";
}

function receiptDate(value) {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

function openSaleReceipt(saleId) {
  const state = loadState();
  const sale = state.sales.find((item) => item.id === saleId);
  if (!sale) return;

  const items = sale.items || [];
  const hideFinancialValues = hideSaleFinancialValues(state);
  const modal = document.createElement("div");
  modal.className = "payment-modal";
  modal.innerHTML = `
    <div class="payment-panel receipt-panel">
      <div class="receipt-paper" data-print-receipt>
        <div class="receipt-brand">
          <strong>${escapeHtml(state.settings.companyName || "ESTOQ")}</strong>
          <span>Comprovante interno de venda</span>
        </div>
        <div class="receipt-meta">
          <span>No. ${saleReceiptNumber(sale.id)}</span>
          <span>${receiptDate(sale.date)}</span>
        </div>
        <div class="receipt-lines">
          <div><span>Cliente</span><strong>${customerName(state, sale.customerId)}</strong></div>
          <div><span>Pagamento</span><strong>${escapeHtml(sale.payment)}</strong></div>
          <div><span>Vendedor</span><strong>${saleSellerName(state, sale.sellerId)}</strong></div>
        </div>
        <div class="receipt-items">
          <div class="receipt-items-head"><span>Produto</span><span>Total</span></div>
          ${
            items
              .map(
                (item) => `
                  <div class="receipt-item">
                    <div>
                      <strong>${productName(state, item.productId)}</strong>
                      <small>${item.qty} ${productUnit(state.products.find((product) => product.id === item.productId))} x ${displayMoney(item.price, hideFinancialValues)}</small>
                    </div>
                    <b>${displayMoney(Number(item.qty || 0) * Number(item.price || 0), hideFinancialValues)}</b>
                  </div>
                `
              )
              .join("") || '<div class="receipt-item"><strong>Sem itens</strong></div>'
          }
        </div>
        ${
          Number(sale.discountAmount || 0) > 0
            ? `<div class="receipt-lines"><div><span>Desconto</span><strong>${displayMoney(sale.discountAmount, hideFinancialValues)}</strong></div></div>`
            : ""
        }
        <div class="receipt-total">
          <span>Total</span>
          <strong>${displayMoney(sale.total, hideFinancialValues)}</strong>
        </div>
        <p class="receipt-footer">Comprovante interno. Não substitui documento fiscal.</p>
      </div>
      <div class="form-actions receipt-actions">
        <button class="button ghost" type="button" data-close-receipt>Fechar</button>
        <button class="button primary" type="button" data-print-sale>${icon("receipt", 18)} Imprimir</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  modal.querySelector("[data-close-receipt]").addEventListener("click", () => modal.remove());
  modal.querySelector("[data-print-sale]").addEventListener("click", () => {
    document.body.classList.add("printing-receipt");
    window.print();
    setTimeout(() => document.body.classList.remove("printing-receipt"), 400);
  });
}

function validateSaleItems(state, items) {
  if (!items.length) return "Adicione pelo menos um produto na venda.";

  for (const item of items) {
    const product = state.products.find((productItem) => productItem.id === item.productId);
    if (!product) return "Produto não encontrado.";
    if (product.active === false) return `${product.name} está inativo.`;
    if (Number(item.qty || 0) <= 0) return "Quantidade deve ser maior que zero.";
    if (Number(item.qty || 0) > Number(product.stock || 0)) return `Quantidade maior que o estoque de ${product.name}.`;
  }

  return "";
}

async function commitSale(data) {
  const state = loadState();
  const currentUser = state.users.find((user) => user.id === state.session);
  const sellerId = hasPermission(currentUser, "chooseSaleSeller") ? data.sellerId || "" : currentUser?.id || "";
  const seller = state.users.find((user) => user.id === sellerId);
  const items = saleItemsFromCart(data);
  const itemError = validateSaleItems(state, items);
  if (itemError) {
    toast(itemError, "danger");
    return false;
  }
  if (data.payment === "Fiado" && !hasPlanFeature(state, "receivables")) {
    toast("Venda fiado está disponível em um plano superior.", "danger");
    return false;
  }
  if (data.payment === "Fiado" && (!data.customerId || data.customerId === "walkin")) {
    toast("Venda fiado precisa de cliente cadastrado.", "danger");
    return false;
  }

  const isCreditSale = data.payment === "Fiado";
  const subtotal = cartTotal(state, items);
  const discountAmount = saleDiscountFromData(data, subtotal);
  if (discountAmount >= subtotal && subtotal > 0) {
    toast("O desconto não pode zerar ou ultrapassar a venda.", "danger");
    return false;
  }
  let dueDate = null;
  if (isCreditSale) {
    const dueDays = Number(data.dueDays || 0);
    if (!dueDays || dueDays < 1) {
      toast("Informe o prazo de pagamento em dias.", "danger");
      return false;
    }
    const due = new Date();
    due.setDate(due.getDate() + dueDays);
    dueDate = due.toISOString().slice(0, 10);
  }
  const result = await registerSaleCartInSupabase({
    items,
    customerId: data.customerId || "walkin",
    payment: data.payment,
    dueDate,
    sellerId,
    sellerCommissionRate: ["seller", "seller_cashier"].includes(seller?.role) ? Number(seller.commissionRate || 0) : 0,
    discountAmount,
  });

  if (!result.ok) {
    toast(result.message, "danger");
    return false;
  }

  saleSelectedProduct = "";
  saleCart = [];
  toast(isCreditSale ? "Venda fiado registrada e estoque atualizado." : "Venda registrada e estoque atualizado.");
  openSaleReceipt(result.saleId);
  return result;
}

function openPixConfirmation(data) {
  const state = loadState();
  const items = saleItemsFromCart(data);
  const total = saleNetTotal(state, items, data);
  const itemCount = items.reduce((sum, item) => sum + Number(item.qty || 0), 0);
  pendingSale = { ...data, items };
  const modal = document.createElement("div");
  modal.className = "payment-modal";
  modal.innerHTML = `
    <div class="payment-panel small-panel">
      <span class="eyebrow">Pix manual</span>
      <h2>Confirmar Pix recebido</h2>
      <div class="manual-payment-box">
        ${icon("cash", 24)}
        <div>
          <strong>${money(total)}</strong>
          <span>${itemCount} item(ns) no carrinho</span>
        </div>
      </div>
      <div class="alert-box">
        <strong>Confira fora do ESTOQ</strong>
        <p>Receba o Pix no app do banco ou na maquininha. Depois confirme abaixo para registrar a venda, baixar estoque e lançar no caixa.</p>
      </div>
      <div class="form-actions">
        <button class="button ghost danger-text" type="button" data-cancel-pix>Cancelar venda</button>
        <button class="button primary" type="button" data-confirm-pix>Confirmar recebimento</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  modal.querySelector("[data-cancel-pix]").addEventListener("click", () => {
    pendingSale = null;
    modal.remove();
    toast("Venda cancelada antes da confirmação.", "warning");
  });

  modal.querySelector("[data-confirm-pix]").addEventListener("click", async () => {
    const button = modal.querySelector("[data-confirm-pix]");
    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = "Confirmando...";

    if (pendingSale && (await commitSale(pendingSale))) {
      pendingSale = null;
      modal.remove();
      document.getElementById("sale-form")?.reset();
      const dueDateField = document.querySelector("[data-due-date-field]");
      if (dueDateField) dueDateField.hidden = true;
      const dueDaysInput = dueDateField?.querySelector('[name="dueDays"]');
      if (dueDaysInput) dueDaysInput.value = "";
    } else {
      button.disabled = false;
      button.textContent = originalText;
    }
  });
}

async function cancelSale(saleId, reason) {
  const result = await reverseSaleInSupabase({ saleId, action: "canceled", reason });
  if (!result.ok) {
    toast(result.message, "danger");
    return;
  }
  toast("Venda cancelada e estoque devolvido.", "warning");
}

async function refundSale(saleId, reason) {
  const result = await reverseSaleInSupabase({ saleId, action: "refunded", reason });
  if (!result.ok) {
    toast(result.message, "danger");
    return;
  }
  toast("Venda estornada, estoque devolvido e caixa ajustado.", "warning");
}

function requireSaleAuthorization(actionLabel, onSuccess) {
  const modal = document.createElement("div");
  modal.className = "payment-modal";
  modal.innerHTML = `
    <div class="payment-panel small-panel">
      <span class="eyebrow">Autorização obrigatória</span>
      <h2>${actionLabel}</h2>
      <label>Motivo
        <textarea name="reason" rows="3" placeholder="Explique o motivo" required autofocus></textarea>
      </label>
      <p class="muted">A operação será validada pelo seu cargo no sistema. Somente proprietário ou gerente autorizado consegue concluir.</p>
      <div class="form-actions">
        <button class="button ghost" type="button" data-close-password>Voltar</button>
        <button class="button primary" type="button" data-confirm-password>Confirmar</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const reasonInput = modal.querySelector('[name="reason"]');
  reasonInput.focus();

  modal.querySelector("[data-close-password]").addEventListener("click", () => modal.remove());
  modal.querySelector("[data-confirm-password]").addEventListener("click", () => {
    if (!reasonInput.value.trim()) {
      toast("Informe o motivo.", "danger");
      return;
    }
    modal.remove();
    onSuccess(reasonInput.value.trim());
  });
}

function openSaleActionMenu(saleId) {
  const state = loadState();
  const sale = state.sales.find((item) => item.id === saleId);
  if (!sale) return;
  const user = state.users.find((item) => item.id === state.session);
  const canReverse = hasPermission(user, "reverseSale");
  const reversed = ["refunded", "canceled"].includes(sale.status);
  const hideFinancialValues = hideSaleFinancialValues(state);

  const modal = document.createElement("div");
  modal.className = "payment-modal";
  modal.innerHTML = `
    <div class="payment-panel small-panel">
      <span class="eyebrow">Ações da venda</span>
      <h2>${displayMoney(sale.total, hideFinancialValues)}</h2>
      <p class="muted">${shortDate(sale.date)} · ${customerName(state, sale.customerId)}</p>
      <div class="settings-actions vertical-actions">
        <button class="button primary" type="button" data-action-receipt>${icon("receipt", 18)} Ver comprovante</button>
        <button class="button ghost danger-text" type="button" data-action-cancel ${reversed || !canReverse ? "disabled" : ""}>Cancelar venda</button>
        <button class="button soft" type="button" data-action-refund ${reversed || !canReverse ? "disabled" : ""}>Estornar venda</button>
        <button class="button ghost" type="button" data-action-close>Voltar</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  modal.querySelector("[data-action-close]").addEventListener("click", () => modal.remove());
  modal.querySelector("[data-action-receipt]").addEventListener("click", () => {
    modal.remove();
    openSaleReceipt(saleId);
  });
  modal.querySelector("[data-action-cancel]").addEventListener("click", () => {
    modal.remove();
    requireSaleAuthorization("Cancelar venda", (reason) => cancelSale(saleId, reason));
  });
  modal.querySelector("[data-action-refund]")?.addEventListener("click", () => {
    modal.remove();
    requireSaleAuthorization("Estornar venda", (reason) => refundSale(saleId, reason));
  });
}

function wireSale() {
  const form = document.getElementById("sale-form");
  const productSelect = form?.querySelector('[name="productId"]');
  const qtyInput = form?.querySelector('[name="qty"]');
  const paymentSelect = form?.querySelector('[name="payment"]');
  const dueDateField = document.querySelector("[data-due-date-field]");
  const optionalFields = document.querySelector(".sale-optional-fields");
  const totalPreview = document.getElementById("sale-total");
  const submitTotalPreview = document.querySelector("[data-sale-submit-total]");
  const discountInput = form?.querySelector('[name="discountAmount"]');
  const addButton = document.querySelector("[data-add-sale-item]");

  const updatePreview = () => {
    const state = loadState();
    const data = form ? formData(form) : {};
    const total = money(saleNetTotal(state, saleItemsFromCart(data), data));
    if (totalPreview) totalPreview.textContent = total;
    if (submitTotalPreview) submitTotalPreview.textContent = total;
  };

  const syncCreditFields = () => {
    const isCreditSale = paymentSelect?.value === "Fiado";
    if (dueDateField) dueDateField.hidden = !isCreditSale;
    const dueDaysInput = dueDateField?.querySelector('[name="dueDays"]');
    if (!isCreditSale && dueDaysInput) dueDaysInput.value = "";
    if (optionalFields && isCreditSale) optionalFields.open = true;
  };

  const addCurrentItem = () => {
    const state = loadState();
    const product = state.products.find((item) => item.id === productSelect?.value);
    const qty = Number(qtyInput?.value || 0);
    if (!product) {
      toast("Escolha um produto para adicionar.", "danger");
      return;
    }
    if (qty <= 0) {
      toast("Informe uma quantidade maior que zero.", "danger");
      return;
    }
    const currentQty = saleCart.find((item) => item.productId === product.id)?.qty || 0;
    if (currentQty + qty > Number(product.stock || 0)) {
      toast(`Estoque insuficiente para ${product.name}.`, "danger");
      return;
    }
    saleCart = saleCart.filter((item) => item.productId !== product.id);
    saleCart.push({ productId: product.id, qty: currentQty + qty });
    saleSelectedProduct = product.id;
    toast(`${product.name} adicionado ao carrinho.`);
    window.dispatchEvent(new CustomEvent("state:changed"));
  };

  productSelect?.addEventListener("change", () => {
    saleSelectedProduct = productSelect.value;
  });
  qtyInput?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      addCurrentItem();
    }
  });
  addButton?.addEventListener("click", addCurrentItem);
  paymentSelect?.addEventListener("change", syncCreditFields);
  discountInput?.addEventListener("input", updatePreview);
  syncCreditFields();
  updatePreview();

  document.querySelectorAll("[data-remove-sale-item]").forEach((button) => {
    button.addEventListener("click", () => {
      saleCart = saleCart.filter((item) => item.productId !== button.dataset.removeSaleItem);
      window.dispatchEvent(new CustomEvent("state:changed"));
    });
  });

  document.querySelector("[data-clear-sale-cart]")?.addEventListener("click", () => {
    saleCart = [];
    toast("Carrinho limpo.", "warning");
    window.dispatchEvent(new CustomEvent("state:changed"));
  });

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitButton = form.querySelector('button[type="submit"]');
    const originalText = submitButton?.textContent || "";
    const data = formData(form);
    const state = loadState();
    const items = saleItemsFromCart(data);
    const itemError = validateSaleItems(state, items);
    if (itemError) {
      toast(itemError, "danger");
      return;
    }
    if (data.payment === "Fiado" && (!data.customerId || data.customerId === "walkin")) {
      toast("Venda fiado precisa de cliente cadastrado.", "danger");
      return;
    }
    if (saleDiscountFromData(data, cartTotal(state, items)) >= cartTotal(state, items)) {
      toast("O desconto não pode zerar ou ultrapassar a venda.", "danger");
      return;
    }

    if (data.payment === "Pix") {
      openPixConfirmation(data);
      return;
    }

    if (submitButton) {
      submitButton.disabled = true;
      submitButton.textContent = "Salvando venda...";
    }

    const saved = await commitSale(data);

    if (submitButton) {
      submitButton.disabled = false;
      submitButton.textContent = originalText;
    }

    if (saved) {
      form.reset();
      syncCreditFields();
      updatePreview();
    }
  });

  bindTouchAction(document.querySelector("[data-scan-sale]"), () => {
    openScanner(
      async (code) => {
        const result = await findProductByBarcodeInSupabase(code);
        if (!result.ok) {
          toast(result.message, "danger");
          return;
        }

        const product = result.product;
        if (!product) {
          toast("Produto não cadastrado. Cadastre o produto antes de vender.", "warning");
          return;
        }
        if (product.active === false) {
          toast("Este produto está inativo.", "warning");
          return;
        }
        if (Number(product.stock || 0) <= 0) {
          toast("Produto encontrado, mas sem estoque disponível.", "warning");
          return;
        }
        const currentQty = saleCart.find((item) => item.productId === product.id)?.qty || 0;
        if (currentQty + 1 > Number(product.stock || 0)) {
          toast(`Estoque insuficiente para ${product.name}.`, "danger");
          return;
        }
        saleCart = saleCart.filter((item) => item.productId !== product.id);
        saleCart.push({ productId: product.id, qty: currentQty + 1 });
        saleSelectedProduct = product.id;
        window.dispatchEvent(new CustomEvent("state:changed"));
        toast(`${product.name} adicionado ao carrinho.`);
      },
      {
        title: "Ler produto da venda",
        message: "Aponte para o código do produto para carregar automaticamente na venda.",
        submitLabel: "Buscar produto",
      }
    );
  });

  document.querySelectorAll("[data-sale-actions]").forEach((button) => {
    button.addEventListener("click", () => openSaleActionMenu(button.dataset.saleActions));
  });

  document.querySelectorAll("[data-sale-period]").forEach((button) => {
    button.addEventListener("click", () => {
      salePeriod = button.dataset.salePeriod;
      window.dispatchEvent(new CustomEvent("state:changed"));
    });
  });

  document.querySelector("[data-sale-search]")?.addEventListener("input", (event) => {
    saleQuery = event.target.value;
    window.dispatchEvent(new CustomEvent("state:changed"));
  });
}

export function renderSale() {
  const state = loadState();
  const activeProducts = state.products.filter((item) => item.active !== false);
  const product = activeProducts.find((item) => item.id === saleSelectedProduct) || activeProducts[0];
  saleCart = saleCart.filter((cartItem) => {
    const cartProduct = state.products.find((item) => item.id === cartItem.productId);
    return cartProduct && cartProduct.active !== false;
  });
  const allowReceivables = hasPlanFeature(state, "receivables");
  const currentUser = state.users.find((user) => user.id === state.session);
  const canChooseSeller = hasPermission(currentUser, "chooseSaleSeller");
  const canSeeAllSales = hasPermission(currentUser, "viewReports");
  const hideFinancialValues = hideSaleFinancialValues(state);
  const sellers = canChooseSeller
    ? state.users.filter((user) => user.active !== false && ["seller", "seller_cashier", "cashier", "manager", "owner"].includes(user.role))
    : [currentUser].filter(Boolean);
  const defaultSellerId = canChooseSeller ? "" : currentUser?.id || "";
  const visibleSales = canSeeAllSales ? state.sales : state.sales.filter((sale) => sale.sellerId === currentUser?.id);
  const filteredSales = visibleSales
    .filter((sale) => inSalePeriod(sale.date, salePeriod))
    .filter((sale) =>
      normalize(`${money(sale.total)} ${sale.total} ${customerName(state, sale.customerId)} ${sale.payment} ${saleSellerName(state, sale.sellerId)} ${(sale.items || [])
        .map((item) => productName(state, item.productId))
        .join(" ")}`).includes(normalize(saleQuery))
    )
    .sort(byDateDesc);
  const currentTotal = cartTotal(state);
  const inactiveProductsCount = state.products.filter((item) => item.active === false).length;
  const cartQuantity = saleCart.reduce((sum, item) => sum + Number(item.qty || 0), 0);
  const filteredTotal = filteredSales.reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  const averageTicket = filteredSales.length ? filteredTotal / filteredSales.length : 0;
  const salePeriodText =
    {
      day: "Dia",
      week: "Semana",
      fortnight: "15 dias",
      month: "Mes",
      year: "Ano",
      all: "Todos"
    }[salePeriod] || "Periodo";
  queueMicrotask(wireSale);

  return `
    <div class="sale-page-redesign">
    <div class="sale-premium-top">
      <div>
        <span class="eyebrow">Vendas</span>
        <h1>Vender</h1>
        <p>Registre vendas rapidamente e acompanhe seu caixa em tempo real.</p>
      </div>
      <div class="sale-premium-actions">
        <span class="sale-live-pill">${icon("cart", 16)} Caixa rapido</span>
      </div>
    </div>
    <div class="sale-layout sale-layout-redesign">
      <form id="sale-form" class="panel form-panel sale-panel sale-panel-redesign">
        <div class="section-head sale-card-head">
          <div>
            <span class="eyebrow">Venda rápida</span>
            <h2>Carrinho e pagamento</h2>
          </div>
        </div>
        <div class="sale-command-row">
          <div class="sale-search-strip">
            <span>${icon("search", 17)} Busque por produto, codigo ou leia o codigo de barras</span>
          </div>
          <button class="button soft sale-scan-action" type="button" data-scan-sale>${icon("scan", 18)} Escanear produto</button>
        </div>
        <div class="sale-helper-strip">
          <strong>Caixa rápido</strong>
          <span>Escolha o produto, informe a quantidade e adicione ao carrinho.</span>
        </div>
        <div class="form-grid sale-product-grid">
          <label class="span-2">Produto
            <select name="productId" required>
              ${state.products
                .filter((item) => item.active !== false)
                .map(
                  (item) =>
                    `<option value="${escapeHtml(item.id)}" ${item.id === product?.id ? "selected" : ""}>${escapeHtml(item.name)} · ${money(effectiveProductPrice(item))}${productDiscountPercent(item) ? " com desconto" : ""} · ${item.stock} ${productUnit(item)}.</option>`
                )
                .join("") || '<option value="">Nenhum produto ativo disponivel</option>'}
            </select>
            <small class="sale-product-hint">Estoque atual: ${product?.stock || 0} ${productUnit(product)} - ${money(effectiveProductPrice(product))}${productDiscountPercent(product) ? ` (${productDiscountPercent(product)}% off por validade)` : ""}</small>
            ${inactiveProductsCount ? `<small class="sale-product-hint">Produtos inativos não aparecem na venda. Ative o produto no cadastro para vender.</small>` : ""}
          </label>
          <label>Quantidade
            <input name="qty" type="number" min="1" max="${product?.stock || 1}" value="1" required />
          </label>
          <div class="sale-add-action">
            <button class="button primary wide sale-add-button" type="button" data-add-sale-item>${icon("plus", 18)} Adicionar</button>
          </div>
        </div>

        <div class="sale-cart">
          <div class="sale-cart-head">
            <div>
              <strong>Carrinho</strong>
              <span>${cartQuantity} item(ns)</span>
            </div>
            <b>${money(currentTotal)}</b>
          </div>
          <div class="sale-cart-list">
            ${
              saleCart
                .map((cartItem) => {
                  const cartProduct = state.products.find((item) => item.id === cartItem.productId);
                  return `
                    <div class="sale-cart-row">
                      <div>
                        <strong>${escapeHtml(cartProduct?.name || "Produto removido")}</strong>
                        <small>${cartItem.qty} ${productUnit(cartProduct)} x ${money(effectiveProductPrice(cartProduct))}</small>
                      </div>
                      <div class="row-actions">
                        <b>${money(Number(cartItem.qty || 0) * Number(effectiveProductPrice(cartProduct)))}</b>
                        <button class="icon-button" type="button" data-remove-sale-item="${escapeHtml(cartItem.productId)}" title="Remover item">${icon("trash", 17)}</button>
                      </div>
                    </div>
                  `;
                })
                .join("") || '<div class="sale-cart-empty">Adicione produtos para montar a venda.</div>'
            }
          </div>
          ${saleCart.length ? '<button class="button ghost danger-text sale-clear" type="button" data-clear-sale-cart>Limpar carrinho</button>' : ""}
        </div>

        <div class="sale-checkout-box">
          <div class="sale-checkout-head">
            <span class="eyebrow">Pagamento</span>
            <strong>Fechar venda</strong>
          </div>
          <div class="form-grid">
          <label>Forma de pagamento
            <select name="payment">
              <option>Pix</option>
              <option>Dinheiro</option>
              <option>Débito</option>
              <option>Crédito</option>
              <option>Boleto</option>
              ${allowReceivables ? "<option>Fiado</option>" : ""}
            </select>
          </label>
          <label>Desconto (%)
            <input name="discountAmount" inputmode="decimal" placeholder="0%" />
          </label>
          <div class="phase-note span-2">
            Confira o pagamento fora do ESTOQ antes de finalizar. Pix, crédito e débito são manuais nesta fase.
          </div>
          <label data-due-date-field>Prazo do fiado
            <input name="dueDays" type="number" min="1" inputmode="numeric" placeholder="Informe os dias" />
          </label>
          <details class="sale-optional-fields span-2">
            <summary>Cliente e vendedor</summary>
            <div class="form-grid">
          <label>Cliente
            <select name="customerId">
              <option value="walkin">Cliente avulso / não informado</option>
              ${state.customers
                .map(
                  (customer) =>
                    `<option value="${escapeHtml(customer.id)}">${escapeHtml(customer.name)} · ${escapeHtml(customer.documentType?.toUpperCase() || "NÃO INFORMADO")} ${escapeHtml(customer.document || "")}</option>`
                )
                .join("")}
            </select>
          </label>
          <label>Vendedor
            <select name="sellerId">
              ${canChooseSeller ? '<option value="">Não informado</option>' : ""}
              ${sellers
                .map((seller) => `<option value="${escapeHtml(seller.id)}" ${seller.id === defaultSellerId ? "selected" : ""}>${escapeHtml(seller.name)}${["seller", "seller_cashier"].includes(seller.role) ? ` - ${Number(seller.commissionRate || 0).toFixed(2)}%` : ""}</option>`)
                .join("")}
            </select>
          </label>
            </div>
          </details>
          </div>
        </div>
        <div class="sale-total">
          <span>Total a receber</span>
          <strong id="sale-total">${money(currentTotal)}</strong>
        </div>
        <button class="button primary wide sale-submit-button" type="submit">
          <span>${icon("cart", 18)} ${cartQuantity} item(ns)</span>
          <strong>Finalizar venda</strong>
          <span data-sale-submit-total>${money(currentTotal)}</span>
        </button>
      </form>

      <section class="panel sale-history-panel sale-history-panel-redesign">
        <div class="section-head sale-card-head">
          <div>
            <span class="eyebrow">Histórico</span>
            <h2>${canSeeAllSales ? "Vendas recentes" : "Minhas vendas"}</h2>
          </div>
        </div>
        <div class="sale-history-summary">
          <article>
            <span>Vendas no filtro</span>
            <strong>${filteredSales.length}</strong>
          </article>
          <article>
            <span>Total vendido</span>
            <strong>${displayMoney(filteredTotal, hideFinancialValues)}</strong>
          </article>
          <article>
            <span>Ticket medio</span>
            <strong>${displayMoney(averageTicket, hideFinancialValues)}</strong>
          </article>
          <article>
            <span>Periodo</span>
            <strong>${salePeriodText}</strong>
          </article>
        </div>
        <div class="segmented cash-periods">
          <button class="${salePeriod === "day" ? "active" : ""}" data-sale-period="day">Dia</button>
          <button class="${salePeriod === "week" ? "active" : ""}" data-sale-period="week">Semana</button>
          <button class="${salePeriod === "fortnight" ? "active" : ""}" data-sale-period="fortnight">15 dias</button>
          <button class="${salePeriod === "month" ? "active" : ""}" data-sale-period="month">Mês</button>
          <button class="${salePeriod === "year" ? "active" : ""}" data-sale-period="year">Ano</button>
          <button class="${salePeriod === "all" ? "active" : ""}" data-sale-period="all">Todos</button>
        </div>
        <input class="search-input table-search" data-sale-search placeholder="Buscar valor, produto ou cliente" value="${escapeHtml(saleQuery)}" />
        <div class="sale-history-list">
          ${saleHistoryCards(state, filteredSales, hideFinancialValues)}
        </div>
      </section>
      <aside class="sale-side-widgets">
        <article class="sale-alert-widget">
          <span class="eyebrow">Alertas importantes</span>
          <div><strong>Estoque baixo</strong><small>Confira produtos que precisam de reposicao.</small></div>
          <div><strong>Contas a receber</strong><small>Acompanhe vendas no fiado antes do vencimento.</small></div>
        </article>
        <article class="sale-tip-widget">
          <span class="eyebrow">Dica de venda</span>
          <strong>Registre o vendedor em cada venda.</strong>
          <small>Assim voce acompanha desempenho, comissoes e atendimento por funcionario.</small>
        </article>
      </aside>
    </div>
    </div>
  `;
}
