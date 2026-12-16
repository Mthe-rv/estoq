import { registerPurchaseInSupabase, saveSupplierToSupabase, syncSuppliersFromSupabase } from "../suppliersApi.js";
import { loadState } from "../store.js";
import { byDateDesc, displayMoney, escapeHtml, formData, formatCpfCnpj, formatPhone, hasPermission, moneyInputValue, normalize, parseMoneyInput, productName, shortDate, toast } from "../utils.js";

let supplierQuery = "";

function supplierName(state, supplierId) {
  return escapeHtml(state.suppliers.find((supplier) => supplier.id === supplierId)?.name || "Fornecedor removido");
}

function supplierSearchText(supplier) {
  return normalize(`${supplier.name || ""} ${supplier.phone || ""} ${supplier.document || ""} ${supplier.email || ""} ${supplier.contact || ""}`);
}

function filterSupplierCards(query) {
  const term = normalize(query);
  const cards = document.querySelectorAll("[data-supplier-card]");
  let visibleCount = 0;

  cards.forEach((card) => {
    const visible = !term || card.dataset.search?.includes(term);
    card.hidden = !visible;
    if (visible) visibleCount += 1;
  });

  const empty = document.getElementById("supplier-empty-state");
  if (empty) empty.hidden = visibleCount > 0;
}

function wireMoneyInputs(container = document) {
  container.querySelectorAll(".money-field").forEach((input) => {
    input.addEventListener("focus", () => {
      input.value = String(parseMoneyInput(input.value) || "").replace(".", ",");
    });
    input.addEventListener("blur", () => {
      input.value = moneyInputValue(parseMoneyInput(input.value));
    });
  });
}

function wireSuppliers() {
  const supplierForm = document.getElementById("supplier-form");
  const purchaseForm = document.getElementById("purchase-form");
  const supplierSearch = document.getElementById("supplier-search");
  const supplierPhone = supplierForm?.querySelector('[name="phone"]');
  const supplierDocument = supplierForm?.querySelector('[name="document"]');

  syncSuppliersFromSupabase();
  wireMoneyInputs();

  supplierPhone?.addEventListener("input", () => {
    supplierPhone.value = formatPhone(supplierPhone.value);
  });
  supplierDocument?.addEventListener("input", () => {
    supplierDocument.value = formatCpfCnpj(supplierDocument.value);
  });

  supplierSearch?.addEventListener("input", (event) => {
    supplierQuery = event.target.value;
    filterSupplierCards(supplierQuery);
  });
  filterSupplierCards(supplierQuery);

  supplierForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = formData(supplierForm);
    const button = supplierForm.querySelector('button[type="submit"]');
    const originalText = button?.textContent || "";

    if (button) {
      button.disabled = true;
      button.textContent = "Salvando...";
    }

    const result = await saveSupplierToSupabase({
      name: data.name?.trim(),
      phone: data.phone?.trim(),
      document: data.document?.trim(),
      email: data.email?.trim(),
      street: data.street?.trim(),
      number: data.number?.trim(),
      district: data.district?.trim(),
      complement: data.complement?.trim(),
      notes: data.notes?.trim(),
    });

    if (button) {
      button.disabled = false;
      button.textContent = originalText;
    }

    if (!result.ok) {
      toast(result.message, "danger");
      return;
    }

    toast("Fornecedor cadastrado.");
    supplierForm.reset();
    window.dispatchEvent(new CustomEvent("state:changed"));
  });

  purchaseForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = formData(purchaseForm);
    const button = purchaseForm.querySelector('button[type="submit"]');
    const originalText = button?.textContent || "";

    if (button) {
      button.disabled = true;
      button.textContent = "Registrando...";
    }

    const result = await registerPurchaseInSupabase({
      supplierId: data.supplierId,
      productId: data.productId,
      qty: data.qty,
      unitCost: parseMoneyInput(data.unitCost),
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

    toast("Compra registrada, estoque atualizado e caixa lançado.");
    purchaseForm.reset();
    window.dispatchEvent(new CustomEvent("state:changed"));
  });
}

function supplierCards(suppliers) {
  const cards = suppliers
    .map(
      (supplier) => `
        <article class="supplier-card" data-supplier-card data-search="${escapeHtml(supplierSearchText(supplier))}">
          <div>
            <strong>${escapeHtml(supplier.name)}</strong>
            <small>${escapeHtml(supplier.email || supplier.contact || "E-mail não informado")}</small>
          </div>
          <div class="supplier-info-grid">
            <span><b>CPF/CNPJ</b>${escapeHtml(supplier.document || "Não informado")}</span>
            <span><b>Telefone</b>${escapeHtml(supplier.phone || "Sem telefone")}</span>
            <span class="span-2"><b>Endereço</b>${escapeHtml([supplier.street || supplier.address, supplier.number, supplier.district].filter(Boolean).join(", ") || "Não informado")}</span>
          </div>
        </article>
      `
    )
    .join("");

  return `${cards}<div id="supplier-empty-state" class="empty-state compact-empty" ${cards ? "hidden" : ""}>Nenhum fornecedor encontrado.</div>`;
}

function purchaseCards(state, hideFinancialValues) {
  const cards = state.purchases
    .slice()
    .sort(byDateDesc)
    .map(
      (purchase) => `
        <article class="purchase-card">
          <div class="purchase-card-head">
            <div>
              <strong>${productName(state, purchase.productId)}</strong>
              <small>${shortDate(purchase.date)} - ${supplierName(state, purchase.supplierId)}</small>
            </div>
            <b>${displayMoney(purchase.total, hideFinancialValues)}</b>
          </div>
          <div class="purchase-card-meta">
            <span><b>Quantidade</b>${purchase.qty} un.</span>
            <span><b>Pagamento</b>${escapeHtml(purchase.payment)}</span>
            <span><b>Total</b>${displayMoney(purchase.total, hideFinancialValues)}</span>
          </div>
        </article>
      `
    )
    .join("");

  return cards || `
    <div class="empty-state supplier-empty-state">
      <strong>Nenhuma compra registrada ainda.</strong>
      <span>Quando você registrar uma entrada por fornecedor, ela aparece aqui organizada por data.</span>
    </div>
  `;
}

export function renderSuppliers() {
  const state = loadState();
  const filteredSuppliers = state.suppliers.filter((supplier) => supplierSearchText(supplier).includes(normalize(supplierQuery)));
  const user = state.users.find((item) => item.id === state.session);
  const hideFinancialValues = Boolean(state.settings.hideValues || !hasPermission(user, "viewFinancialValues"));
  queueMicrotask(wireSuppliers);

  return `
    <div class="supplier-layout">
      <div class="page-grid">
        <form id="purchase-form" class="panel form-panel">
          <div class="section-head">
            <div>
              <span class="eyebrow">Compra</span>
              <h2>Entrada por fornecedor</h2>
            </div>
          </div>
          <div class="info-box compact-info">
            <strong>Para que serve</strong>
            <p>Use fornecedores para registrar de quem você compra, atualizar estoque e acompanhar custo, pagamento e histórico de reposição.</p>
          </div>
          <div class="form-grid">
            <label class="span-2">Fornecedor
              <select name="supplierId" required>
                <option value="">Selecione</option>
                ${state.suppliers.map((supplier) => `<option value="${escapeHtml(supplier.id)}">${escapeHtml(supplier.name)}</option>`).join("")}
              </select>
            </label>
            <label class="span-2">Produto
              <select name="productId" required>
                <option value="">Selecione</option>
                ${state.products
                  .filter((product) => product.active !== false)
                  .map((product) => `<option value="${escapeHtml(product.id)}">${escapeHtml(product.name)} - ${product.stock} ${escapeHtml(product.unit || "un")}</option>`)
                  .join("")}
              </select>
            </label>
            <label>Quantidade
              <input name="qty" type="number" min="0.001" step="0.001" required />
            </label>
            <label>Custo unitário
              <input name="unitCost" class="money-field" inputmode="decimal" required placeholder="R$ 0,00" />
            </label>
            <label class="span-2">Pagamento
              <select name="payment">
                <option>Pix</option>
                <option>Dinheiro</option>
                <option>Crédito</option>
                <option>Débito</option>
                <option>Boleto</option>
                <option>Transferência</option>
              </select>
            </label>
          </div>
          <button class="button primary wide" type="submit">Registrar compra</button>
        </form>
      </div>

      <div class="supplier-main">
        <section class="panel">
          <div class="section-head">
            <div>
              <span class="eyebrow">Histórico</span>
              <h2>Fornecedores cadastrados</h2>
              <small class="muted">Pesquise por nome, telefone, CPF/CNPJ ou e-mail.</small>
            </div>
          </div>
          <input class="search-input table-search" id="supplier-search" placeholder="Buscar fornecedor" value="${escapeHtml(supplierQuery)}" />
          <div class="supplier-card-list">
            ${supplierCards(filteredSuppliers)}
          </div>
        </section>

        <form id="supplier-form" class="panel form-panel">
          <div class="section-head">
            <div>
              <span class="eyebrow">Fornecedor</span>
              <h2>Novo fornecedor</h2>
            </div>
          </div>
          <div class="form-grid">
            <label class="span-2">Razão Social / Nome
              <input name="name" required placeholder="Nome do fornecedor ou empresa" />
            </label>
            <label>Telefone
              <input name="phone" placeholder="(00) 00000-0000" />
            </label>
            <label>CPF/CNPJ
              <input name="document" placeholder="000.000.000-00 ou 00.000.000/0000-00" />
            </label>
            <label>Rua
              <input name="street" placeholder="Rua / avenida" />
            </label>
            <label>Número
              <input name="number" placeholder="Número" />
            </label>
            <label>Bairro
              <input name="district" placeholder="Bairro" />
            </label>
            <label>Complemento
              <input name="complement" placeholder="Sala, bloco, referência" />
            </label>
            <label class="span-2">E-mail
              <input name="email" type="email" placeholder="fornecedor@email.com" />
            </label>
            <label class="span-2">Observações
              <textarea name="notes" rows="3" placeholder="Produtos, prazos, combinados..."></textarea>
            </label>
          </div>
          <button class="button primary wide" type="submit">Salvar fornecedor</button>
        </form>
      </div>

      <section class="panel supplier-purchases-panel">
        <div class="section-head">
          <div>
            <span class="eyebrow">Compras recentes</span>
            <h2>Entradas de fornecedor</h2>
          </div>
        </div>
        <div class="ledger-list purchase-list">
          ${purchaseCards(state, hideFinancialValues)}
        </div>
      </section>
    </div>
  `;
}
