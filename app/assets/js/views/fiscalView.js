import { createInvoiceFromSaleInSupabase, saveFiscalSettingsInSupabase, updateInvoiceStatusInSupabase } from "../fiscalApi.js";
import { loadState } from "../store.js";
import { byDateDesc, customerName, escapeHtml, formData, money, shortDate, toast } from "../utils.js";

function fiscalStatusLabel(status) {
  return {
    rascunho: "rascunho",
    pronta: "pronta",
    emitida: "emitida",
    cancelada: "cancelada",
    erro: "erro",
  }[status] || status;
}

function fiscalStatusTone(status) {
  return {
    rascunho: "warning",
    pronta: "success",
    emitida: "success",
    cancelada: "warning",
    erro: "danger",
  }[status] || "warning";
}

function saleLabel(state, sale) {
  return `${shortDate(sale.date)} - ${customerName(state, sale.customerId)} - ${money(sale.total)}`;
}

function validFiscalSale(sale) {
  return !["canceled", "refunded"].includes(sale.status);
}

function wireFiscal() {
  const settingsForm = document.getElementById("fiscal-settings-form");
  const invoiceForm = document.getElementById("fiscal-invoice-form");

  settingsForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = formData(settingsForm);
    const button = settingsForm.querySelector('button[type="submit"]');
    const originalText = button?.textContent || "";

    if (button) {
      button.disabled = true;
      button.textContent = "Salvando...";
    }

    const result = await saveFiscalSettingsInSupabase({
      legalName: data.legalName,
      tradeName: data.tradeName,
      cnpj: data.cnpj,
      stateRegistration: data.stateRegistration,
      municipalRegistration: data.municipalRegistration,
      taxRegime: data.taxRegime,
      address: data.address,
      number: data.number,
      district: data.district,
      city: data.city,
      state: data.state,
      zipCode: data.zipCode,
      ibgeCode: data.ibgeCode,
      environment: data.environment,
      certificateStatus: data.certificateStatus,
      certificateExpiresAt: data.certificateExpiresAt,
    });

    if (button) {
      button.disabled = false;
      button.textContent = originalText;
    }

    if (!result.ok) {
      toast(result.message, "danger");
      return;
    }

    toast("Dados fiscais salvos.");
    window.dispatchEvent(new CustomEvent("state:changed"));
  });

  invoiceForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = formData(invoiceForm);
    const button = invoiceForm.querySelector('button[type="submit"]');
    const originalText = button?.textContent || "";

    if (button) {
      button.disabled = true;
      button.textContent = "Gerando...";
    }

    const result = await createInvoiceFromSaleInSupabase({
      saleId: data.saleId,
      model: data.model,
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

    toast("Rascunho fiscal criado.");
    invoiceForm.reset();
    window.dispatchEvent(new CustomEvent("state:changed"));
  });

  document.querySelectorAll("[data-fiscal-status]").forEach((button) => {
    button.addEventListener("click", async () => {
      const result = await updateInvoiceStatusInSupabase({
        invoiceId: button.dataset.invoiceId,
        status: button.dataset.fiscalStatus,
      });

      if (!result.ok) {
        toast(result.message, "danger");
        return;
      }

      toast("Status fiscal atualizado.");
      window.dispatchEvent(new CustomEvent("state:changed"));
    });
  });
}

export function renderFiscal() {
  const state = loadState();
  const fiscal = state.fiscalSettings || {};
  const sales = state.sales.filter(validFiscalSale).sort(byDateDesc);
  const invoices = (state.fiscalInvoices || []).slice().sort(byDateDesc);
  queueMicrotask(wireFiscal);

  return `
    <div class="page-grid">
      <section class="metrics-grid">
        <article class="metric-card green"><span>Módulo fiscal</span><strong>Em preparação</strong><small>Sem emissão real nesta fase</small></article>
        <article class="metric-card amber"><span>Rascunhos</span><strong>${invoices.filter((item) => item.status === "rascunho").length}</strong><small>Documentos internos</small></article>
        <article class="metric-card"><span>Integração real</span><strong>Futura</strong><small>SEFAZ ou provedor fiscal</small></article>
      </section>

      <section class="phase-banner">
        <strong>Nota Fiscal em Breve</strong>
        <span>Esta tela guarda dados e rascunhos internos. Ela não autoriza nota fiscal, não substitui NFC-e/NF-e e não envia dados para a SEFAZ.</span>
      </section>

      <div class="split-layout">
        <form id="fiscal-settings-form" class="panel form-panel">
          <div class="section-head">
            <div>
              <span class="eyebrow">Dados fiscais</span>
              <h2>Empresa emissora</h2>
            </div>
          </div>
          <div class="form-grid">
            <label class="span-2">Razão social
              <input name="legalName" value="${escapeHtml(fiscal.legalName || "")}" placeholder="Razão social da empresa" />
            </label>
            <label class="span-2">Nome fantasia
              <input name="tradeName" value="${escapeHtml(fiscal.tradeName || "")}" placeholder="Nome da loja" />
            </label>
            <label>CNPJ
              <input name="cnpj" value="${escapeHtml(fiscal.cnpj || "")}" placeholder="00.000.000/0000-00" />
            </label>
            <label>Inscrição estadual
              <input name="stateRegistration" value="${escapeHtml(fiscal.stateRegistration || "")}" placeholder="IE" />
            </label>
            <label>Inscrição municipal
              <input name="municipalRegistration" value="${escapeHtml(fiscal.municipalRegistration || "")}" placeholder="IM" />
            </label>
            <label>Regime tributário
              <select name="taxRegime">
                <option value="mei" ${fiscal.taxRegime === "mei" ? "selected" : ""}>MEI</option>
                <option value="simples" ${fiscal.taxRegime === "simples" ? "selected" : ""}>Simples Nacional</option>
                <option value="lucro_presumido" ${fiscal.taxRegime === "lucro_presumido" ? "selected" : ""}>Lucro presumido</option>
                <option value="lucro_real" ${fiscal.taxRegime === "lucro_real" ? "selected" : ""}>Lucro real</option>
              </select>
            </label>
            <label class="span-2">Endereço
              <input name="address" value="${escapeHtml(fiscal.address || "")}" placeholder="Rua, avenida..." />
            </label>
            <label>Número
              <input name="number" value="${escapeHtml(fiscal.number || "")}" />
            </label>
            <label>Bairro
              <input name="district" value="${escapeHtml(fiscal.district || "")}" />
            </label>
            <label>Cidade
              <input name="city" value="${escapeHtml(fiscal.city || "")}" />
            </label>
            <label>UF
              <input name="state" maxlength="2" value="${escapeHtml(fiscal.state || "")}" placeholder="SP" />
            </label>
            <label>CEP
              <input name="zipCode" value="${escapeHtml(fiscal.zipCode || "")}" placeholder="00000-000" />
            </label>
            <label>Código IBGE
              <input name="ibgeCode" value="${escapeHtml(fiscal.ibgeCode || "")}" />
            </label>
            <label>Ambiente
              <select name="environment">
                <option value="homologação" ${fiscal.environment !== "producao" ? "selected" : ""}>Teste</option>
                <option value="producao" ${fiscal.environment === "producao" ? "selected" : ""}>Produção</option>
              </select>
            </label>
            <label>Status do certificado
              <select name="certificateStatus">
                <option value="nao_configurado" ${fiscal.certificateStatus !== "configurado" && fiscal.certificateStatus !== "vencido" ? "selected" : ""}>Não configurado</option>
                <option value="configurado" ${fiscal.certificateStatus === "configurado" ? "selected" : ""}>Configurado</option>
                <option value="vencido" ${fiscal.certificateStatus === "vencido" ? "selected" : ""}>Vencido</option>
              </select>
            </label>
            <label>Validade do certificado
              <input name="certificateExpiresAt" type="date" value="${escapeHtml(fiscal.certificateExpiresAt || "")}" />
            </label>
          </div>
          <button class="button primary wide" type="submit">Salvar fiscal</button>
        </form>

        <form id="fiscal-invoice-form" class="panel form-panel">
          <div class="section-head">
            <div>
              <span class="eyebrow">Nota fiscal</span>
              <h2>Criar rascunho</h2>
            </div>
          </div>
          <div class="info-box">
            <strong>Em preparação</strong>
            <p>Use apenas como rascunho interno. A emissão real depende de certificado digital e integração com SEFAZ ou provedor fiscal.</p>
          </div>
          <div class="form-grid">
            <label class="span-2">Venda
              <select name="saleId" required>
                <option value="">Selecione uma venda</option>
                ${sales.map((sale) => `<option value="${escapeHtml(sale.id)}">${saleLabel(state, sale)}</option>`).join("")}
              </select>
            </label>
            <label>Modelo
              <select name="model">
                <option value="nfce">NFC-e</option>
                <option value="nfe">NF-e</option>
              </select>
            </label>
            <label class="span-2">Observação
              <input name="notes" placeholder="Informações adicionais da nota" />
            </label>
          </div>
          <button class="button primary wide" type="submit">Criar rascunho interno</button>
        </form>
      </div>

      <section class="panel">
        <div class="section-head">
          <div>
            <span class="eyebrow">Notas fiscais</span>
            <h2>Histórico fiscal</h2>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Data</th><th>Modelo</th><th>Cliente</th><th>Status</th><th>Total</th><th>Ambiente</th><th>Ação</th></tr></thead>
            <tbody>
              ${
                invoices.length
                  ? invoices
                      .map(
                        (invoice) => `
                          <tr>
                            <td>${shortDate(invoice.date)}</td>
                            <td>${escapeHtml(invoice.model.toUpperCase())}</td>
                            <td>${customerName(state, invoice.customerId)}</td>
                            <td><span class="badge ${fiscalStatusTone(invoice.status)}">${escapeHtml(fiscalStatusLabel(invoice.status))}</span></td>
                            <td>${money(invoice.total)}</td>
                            <td>${invoice.environment === "producao" ? "Produção" : "Teste"}</td>
                            <td>
                              <div class="row-actions">
                                <button class="button soft" type="button" data-invoice-id="${escapeHtml(invoice.id)}" data-fiscal-status="pronta" ${invoice.status === "cancelada" ? "disabled" : ""}>Revisado</button>
                                <button class="button ghost danger-text" type="button" data-invoice-id="${escapeHtml(invoice.id)}" data-fiscal-status="cancelada" ${invoice.status === "cancelada" ? "disabled" : ""}>Cancelar rascunho</button>
                              </div>
                            </td>
                          </tr>
                        `
                      )
                      .join("")
                  : '<tr><td colspan="7">Nenhum rascunho fiscal criado ainda.</td></tr>'
              }
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `;
}
