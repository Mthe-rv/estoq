import { saveCustomerToSupabase, syncCustomersFromSupabase } from "../customersApi.js";
import { loadState } from "../store.js";
import { byDateDesc, displayMoney, escapeHtml, formData, formatCep, formatCnpj, formatCpf, formatPhone, hasPermission, hasPlanFeature, normalize, productName, shortDate, toast } from "../utils.js";

let customerQuery = "";
let syncWarningShown = false;
let editingCustomerId = "";

function documentLabel(customer) {
  if (customer.documentType === "cpf") return `CPF ${escapeHtml(customer.document || "")}`;
  if (customer.documentType === "cnpj") return `CNPJ ${escapeHtml(customer.document || "")}`;
  return "Não informado";
}

function customerValue(customer, key, fallback = "") {
  return escapeHtml(customer?.[key] || fallback);
}

function customerSearchText(customer) {
  return normalize(
    `${customer.name || ""} ${customer.phone || ""} ${customer.email || ""} ${customer.document || ""} ${customer.documentType || ""} ${customer.city || ""} ${customer.address || ""} ${customer.street || ""} ${customer.number || ""} ${customer.district || ""} ${customer.complement || ""} ${customer.zipCode || ""}`
  );
}

function filterCustomerCards(query) {
  const term = normalize(query);
  const cards = document.querySelectorAll("[data-customer-card]");
  let visibleCount = 0;

  cards.forEach((card) => {
    const visible = !term || card.dataset.search?.includes(term);
    card.hidden = !visible;
    if (visible) visibleCount += 1;
  });

  const empty = document.getElementById("customer-empty-state");
  if (empty) empty.hidden = visibleCount > 0;
}

function customerHistory(customer, state, hideFinancialValues) {
  const purchases = state.sales
    .filter((sale) => sale.customerId === customer.id && !["canceled", "refunded"].includes(sale.status))
    .sort(byDateDesc)
    .slice(0, 3);

  if (!purchases.length) {
    return `
      <div class="customer-history">
        <strong>Historico do cliente</strong>
        <p class="empty-state compact-empty">Nenhuma compra registrada para este cliente.</p>
      </div>
    `;
  }

  return `
    <div class="customer-history">
      <strong>Historico do cliente</strong>
      ${purchases
        .map((sale) => {
          const items = (sale.items || [])
            .slice(0, 2)
            .map((item) => productName(state, item.productId))
            .join(", ");
          return `
            <article class="customer-history-row">
              <div>
                <b>${shortDate(sale.date)}</b>
                <small>${escapeHtml(items || "Produtos removidos")} - ${escapeHtml(sale.payment || "Pagamento nao informado")}</small>
              </div>
              <span>${displayMoney(sale.total, hideFinancialValues)}</span>
            </article>
          `;
        })
        .join("")}
    </div>
  `;
}

function wireCustomers() {
  const form = document.getElementById("customer-form");
  const search = document.getElementById("customer-search");
  const docType = form?.querySelector('[name="documentType"]');
  const docInput = form?.querySelector('[name="document"]');
  const phoneInput = form?.querySelector('[name="phone"]');
  const zipInput = form?.querySelector('[name="zipCode"]');
  const streetInput = form?.querySelector('[name="street"]');
  const districtInput = form?.querySelector('[name="district"]');
  const cityInput = form?.querySelector('[name="city"]');

  const syncDocument = () => {
    const disabled = docType?.value === "nao_informado";
    if (docInput) {
      docInput.disabled = disabled;
      docInput.placeholder = disabled ? "Não informado" : docType?.value === "cnpj" ? "00.000.000/0000-00" : "000.000.000-00";
      if (disabled) docInput.value = "";
    }
  };
  docType?.addEventListener("change", syncDocument);
  syncDocument();

  phoneInput?.addEventListener("input", () => {
    phoneInput.value = formatPhone(phoneInput.value);
  });

  docInput?.addEventListener("input", () => {
    if (docType?.value === "cpf") docInput.value = formatCpf(docInput.value);
    if (docType?.value === "cnpj") docInput.value = formatCnpj(docInput.value);
  });

  zipInput?.addEventListener("input", () => {
    zipInput.value = formatCep(zipInput.value);
  });

  zipInput?.addEventListener("blur", async () => {
    const digits = zipInput.value.replace(/\D/g, "");
    if (digits.length !== 8 || !streetInput) return;
    try {
      const response = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      const address = await response.json();
      if (address?.erro) return;
      streetInput.value = address.logradouro || streetInput.value;
      if (districtInput) districtInput.value = address.bairro || districtInput.value;
      if (cityInput) cityInput.value = [address.localidade, address.uf].filter(Boolean).join(" - ");
      toast("Endereço preenchido pelo CEP.");
    } catch {
      toast("Não foi possível buscar o CEP agora.", "warning");
    }
  });

  syncCustomersFromSupabase().then((result) => {
    if (!result.ok && !syncWarningShown) {
      syncWarningShown = true;
      toast(`Clientes ainda não sincronizaram: ${result.message}`, "warning");
    }
  });

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitButton = form.querySelector('button[type="submit"]');
    const originalSubmitText = submitButton?.textContent || "";
    const data = formData(form);
    const payload = {
      name: data.name?.trim(),
      phone: data.phone?.trim(),
      email: data.email?.trim(),
      documentType: data.documentType || "nao_informado",
      document: data.documentType === "nao_informado" ? "" : data.document?.trim(),
      city: data.city?.trim(),
      street: data.street?.trim(),
      number: data.number?.trim(),
      district: data.district?.trim(),
      complement: data.complement?.trim(),
      zipCode: data.zipCode?.trim(),
      notes: data.notes?.trim(),
    };

    if (!payload.name) {
      toast("Informe o nome do cliente.", "danger");
      return;
    }

    if (submitButton) {
      submitButton.disabled = true;
      submitButton.textContent = "Salvando...";
    }

    const result = await saveCustomerToSupabase(payload, editingCustomerId || null);
    if (submitButton) {
      submitButton.disabled = false;
      submitButton.textContent = originalSubmitText;
    }

    if (!result.ok) {
      toast(result.message, "danger");
      return;
    }

    await syncCustomersFromSupabase({ force: true });
    toast(editingCustomerId ? "Cliente atualizado." : "Cliente cadastrado.");
    editingCustomerId = "";
    form.reset();
    syncDocument();
    window.dispatchEvent(new CustomEvent("state:changed"));
  });

  search?.addEventListener("input", (event) => {
    customerQuery = event.target.value;
    filterCustomerCards(customerQuery);
  });
  filterCustomerCards(customerQuery);

  document.querySelector("[data-cancel-customer-edit]")?.addEventListener("click", () => {
    editingCustomerId = "";
    window.dispatchEvent(new CustomEvent("state:changed"));
  });

  document.querySelectorAll("[data-edit-customer]").forEach((button) => {
    button.addEventListener("click", () => {
      editingCustomerId = button.dataset.editCustomer;
      window.dispatchEvent(new CustomEvent("state:changed"));
    });
  });
}

export function renderCustomers() {
  const state = loadState();
  const customers = state.customers;
  const filteredCustomers = customers.filter((customer) => customerSearchText(customer).includes(normalize(customerQuery)));
  const showReceivables = hasPlanFeature(state, "receivables");
  const user = state.users.find((item) => item.id === state.session);
  const hideFinancialValues = Boolean(state.settings.hideValues || !hasPermission(user, "viewFinancialValues"));
  const editingCustomer = state.customers.find((customer) => customer.id === editingCustomerId);
  queueMicrotask(wireCustomers);

  return `
    <div class="split-layout">
      <form id="customer-form" class="panel form-panel">
        <div class="section-head">
          <div>
            <span class="eyebrow">Relacionamento</span>
            <h2>${editingCustomer ? "Editar cliente" : "Novo cliente"}</h2>
          </div>
        </div>
        <div class="form-grid">
          <label class="span-2">Nome
            <input name="name" required placeholder="Cliente ou empresa" value="${customerValue(editingCustomer, "name")}" />
          </label>
          <label>Telefone
            <input name="phone" placeholder="(00) 00000-0000" value="${customerValue(editingCustomer, "phone")}" />
          </label>
          <label>E-mail
            <input name="email" type="email" placeholder="cliente@email.com" value="${customerValue(editingCustomer, "email")}" />
          </label>
          <label>Documento
            <select name="documentType">
              <option value="cpf" ${editingCustomer?.documentType === "cpf" || !editingCustomer ? "selected" : ""}>CPF</option>
              <option value="cnpj" ${editingCustomer?.documentType === "cnpj" ? "selected" : ""}>CNPJ</option>
              <option value="nao_informado" ${editingCustomer?.documentType === "nao_informado" ? "selected" : ""}>Não informado</option>
            </select>
          </label>
          <label>CPF/CNPJ
            <input name="document" placeholder="000.000.000-00" value="${customerValue(editingCustomer, "document")}" />
          </label>
          <label>CEP
            <input name="zipCode" inputmode="numeric" placeholder="00000-000" value="${customerValue(editingCustomer, "zipCode")}" />
          </label>
          <label>Cidade
            <input name="city" placeholder="Cidade" value="${customerValue(editingCustomer, "city")}" />
          </label>
          <label>Rua
            <input name="street" placeholder="Rua / avenida" value="${customerValue(editingCustomer, "street", editingCustomer?.address || "")}" />
          </label>
          <label>Numero
            <input name="number" placeholder="Numero" value="${customerValue(editingCustomer, "number")}" />
          </label>
          <label>Bairro
            <input name="district" placeholder="Bairro" value="${customerValue(editingCustomer, "district")}" />
          </label>
          <label>Complemento
            <input name="complement" placeholder="Apto, sala, referencia" value="${customerValue(editingCustomer, "complement")}" />
          </label>
          <label class="span-2">Observacoes
            <textarea name="notes" rows="3" placeholder="Preferências, histórico, combinados...">${customerValue(editingCustomer, "notes")}</textarea>
          </label>
        </div>
        <button class="button primary wide" type="submit">${editingCustomer ? "Atualizar cliente" : "Salvar cliente"}</button>
        ${editingCustomer ? '<button class="button ghost wide" type="button" data-cancel-customer-edit>Cancelar edicao</button>' : ""}
      </form>

      <section class="panel">
        <div class="section-head">
          <div>
            <span class="eyebrow">Clientes</span>
            <h2>Consulta de clientes</h2>
            <small class="muted">Use Editar para corrigir telefone, documento, endereco ou observacoes do cliente.</small>
          </div>
        </div>
        <input class="search-input table-search" id="customer-search" placeholder="Buscar por nome, CPF ou CNPJ" value="${escapeHtml(customerQuery)}" />
        <div class="customer-card-list">
          ${filteredCustomers
            .map((customer) => {
              const purchases = state.sales.filter((sale) => sale.customerId === customer.id).sort(byDateDesc);
              const total = purchases.reduce((sum, sale) => sum + sale.total, 0);
              const pending = (state.accountsReceivable || [])
                .filter((item) => item.customerId === customer.id && item.status === "open")
                .reduce((sum, item) => sum + Number(item.amount), 0);
              return `
                <article class="customer-card customer-result-card" data-customer-card data-search="${escapeHtml(customerSearchText(customer))}">
                  <div class="customer-card-head">
                    <div>
                      <h3>${escapeHtml(customer.name)}</h3>
                      <small>${escapeHtml(customer.notes || "Sem observacoes")}</small>
                    </div>
                    <button class="button soft compact-button" type="button" data-edit-customer="${escapeHtml(customer.id)}">Editar</button>
                  </div>
                  <div class="customer-meta-grid">
                    <span><b>Documento</b>${documentLabel(customer)}</span>
                    <span><b>Contato</b>${escapeHtml(customer.phone || "Sem telefone")}<small>${escapeHtml(customer.email || "Sem e-mail")}</small></span>
                    <span><b>Endereço</b>${escapeHtml(customer.city || "Não informada")}<small>${escapeHtml([customer.street || customer.address, customer.number, customer.district].filter(Boolean).join(", ") || customer.zipCode || "Sem endereço")}</small></span>
                    <span><b>Compras</b>${purchases.length}${purchases[0] ? `<small>Ultima: ${shortDate(purchases[0].date)}</small>` : "<small>Nenhuma venda</small>"}</span>
                    <span><b>Total</b>${displayMoney(total, hideFinancialValues)}</span>
                    ${showReceivables ? `<span><b>A receber</b><span class="badge ${pending > 0 ? "warning" : "success"}">${displayMoney(pending, hideFinancialValues)}</span></span>` : ""}
                  </div>
                  ${customerHistory(customer, state, hideFinancialValues)}
                </article>
              `;
            })
            .join("")}
          <div id="customer-empty-state" class="empty-state compact-empty" ${filteredCustomers.length ? "hidden" : ""}>Nenhum cliente encontrado.</div>
        </div>
      </section>
    </div>
  `;
}
