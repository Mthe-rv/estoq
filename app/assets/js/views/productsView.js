import { icon } from "../icons.js";
import { deleteProductFromSupabase, findProductByBarcodeInSupabase, saveProductToSupabase, syncProductsFromSupabase } from "../productsApi.js";
import { openScanner } from "../scanner.js";
import { loadState, updateState } from "../store.js";
import { addAudit, bindTouchAction, displayMoney, effectiveProductPrice, escapeHtml, formData, hasPermission, hasPlanFeature, isPlanLimitReached, money, moneyInputValue, normalize, parseMoneyInput, planLimit, planLimitText, planUsageText, productDiscountPercent, productValidity, toast } from "../utils.js";

let editingId = null;
let productQuery = "";
let scannedBarcode = "";
let syncWarningShown = false;

const categoryRules = [
  { category: "Agro", words: ["ração", "ração", "fertilizante", "adubo", "semente", "milho", "soja", "inseticida", "herbicida"] },
  { category: "Mercado", words: ["arroz", "feijao", "feijão", "acucar", "açucar", "oleo", "óleo", "leite", "macarrao", "macarrão"] },
  { category: "Bebidas", words: ["agua", "água", "refrigerante", "suco", "cerveja", "vinho"] },
  { category: "Limpeza", words: ["detergente", "sabao", "sabão", "amaciante", "desinfetante", "alcool", "álcool"] },
  { category: "Higiene", words: ["sabonete", "shampoo", "creme dental", "papel higienico", "papel higiênico"] },
  { category: "Mercearia", words: ["cafe", "café", "biscoito", "farinha", "sal", "tempero"] },
];

function guessCategory(name) {
  const normalized = normalize(name);
  return categoryRules.find((rule) => rule.words.some((word) => normalized.includes(normalize(word))))?.category || "";
}

function productMargin(product) {
  const cost = Number(product?.cost || 0);
  if (!cost) return "";
  return Math.max(0, Math.round(((Number(product?.price || 0) - cost) / cost) * 100));
}

function validityDiscountPreviewText(product) {
  const configuredDiscount = Math.min(100, Math.max(0, Number(product?.expiryDiscountPercent || 0)));
  if (!configuredDiscount) return "Informe um desconto para calcular o novo preco automaticamente.";

  const daysBefore = Math.min(3650, Math.max(0, Number(product?.expiryDiscountDaysBefore ?? 30)));
  const validity = productValidity(product);

  if (validity.days === null) {
    return `Desconto de ${configuredDiscount}% será aplicado quando houver data de validade e faltarem até ${daysBefore} dia(s).`;
  }

  if (!productDiscountPercent(product)) {
    return `Desconto de ${configuredDiscount}% configurado, mas só ativa quando faltarem até ${daysBefore} dia(s). Hoje faltam ${validity.days} dia(s).`;
  }

  return `${money(effectiveProductPrice(product))} com ${configuredDiscount}% de desconto ativo por validade.`;
}

function autoSku(state, name, category) {
  const base = normalize(category || name || "produto")
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 3)
    .toUpperCase() || "SKU";
  const next = String((state.products || []).length + 1).padStart(4, "0");
  return `${base}-${next}`;
}

function csvTemplate() {
  return [
    "nome,categoria,preco,custo,estoque_minimo,estoque_atual,codigo_barras,data_validade,desconto_validade,dias_para_desconto_validade",
    "Produto Exemplo 500g,Geral,28.50,21.20,10,34,7891000200022,2026-07-30,0,30",
    "Produto Promocional 2kg,Geral,49.90,32.50,8,12,7891000100011,2026-07-10,10,30",
  ].join("\n");
}

function downloadCsvTemplate() {
  const blob = new Blob([csvTemplate()], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "modelo-importação-estoq.csv";
  link.click();
  URL.revokeObjectURL(url);
}

function csvValue(value) {
  const text = String(value ?? "");
  return /[;"\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvNumber(value) {
  return Number(value || 0).toFixed(2).replace(".", ",");
}

function productsForCurrentFilter(state) {
  return state.products.filter((product) =>
    normalize(`${product.name} ${product.category} ${product.barcode}`).includes(normalize(productQuery))
  );
}

function productSearchText(product) {
  return normalize(`${product.name || ""} ${product.category || ""} ${product.barcode || ""} ${product.sku || ""}`);
}

function filterProductCards(query) {
  const term = normalize(query);
  const cards = document.querySelectorAll("[data-product-card]");
  let visibleCount = 0;

  cards.forEach((card) => {
    const visible = !term || card.dataset.search?.includes(term);
    card.hidden = !visible;
    if (visible) visibleCount += 1;
  });

  const empty = document.getElementById("product-empty-state");
  if (empty) empty.hidden = visibleCount > 0;
}

function downloadProductsCsv() {
  const state = loadState();
  const products = productsForCurrentFilter(state);
  const headers = [
    "Código de barras",
    "Produto",
    "Categoria",
    "Preço de venda",
    "Custo",
    "Estoque atual",
    "Estoque mínimo",
    "Status do estoque",
    "Valor de venda em estoque",
    "Custo em estoque",
    "SKU",
    "Unidade",
    "Status",
    "NCM",
    "CFOP",
    "Data de validade",
    "Desconto validade (%)",
    "Aplicar desconto faltando até (dias para vencer)",
    "Preço com desconto",
  ];

  const lines = [
    headers.join(";"),
    ...products.map((product) => {
      const stock = Number(product.stock || 0);
      const minStock = Number(product.minStock || 0);
      return [
        product.barcode || "",
        product.name,
        product.category || "",
        csvNumber(product.price),
        csvNumber(product.cost),
        stock,
        minStock,
        stock <= minStock ? "Estoque baixo" : "OK",
        csvNumber(stock * Number(product.price || 0)),
        csvNumber(stock * Number(product.cost || 0)),
        product.sku || "",
        product.unit || "un",
        product.active === false ? "Inativo" : "Ativo",
        product.ncm || "",
        product.cfop || "",
        product.expirationDate || "",
        Number(product.expiryDiscountPercent || 0),
        Number(product.expiryDiscountDaysBefore ?? 30),
        csvNumber(effectiveProductPrice(product)),
      ]
        .map(csvValue)
        .join(";");
    }),
  ];

  const blob = new Blob([`\uFEFF${lines.join("\n")}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `estoq-produtos-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  toast(`${products.length} produtos exportados.`);
}

function splitCsvLine(line, delimiter) {
  const cells = [];
  let current = "";
  let quoted = false;

  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    const next = line[index + 1];
    if (char === '"' && next === '"') {
      current += '"';
      index++;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      cells.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }

  cells.push(current.trim());
  return cells;
}

function getCell(row, aliases) {
  for (const alias of aliases) {
    const key = Object.keys(row).find((item) => normalize(item) === normalize(alias));
    if (key && row[key] !== undefined) return row[key];
  }
  return "";
}

function parseImportCsv(text, defaultMinStock) {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length < 2) return { rows: [], errors: ["A planilha precisa ter cabeçalho e pelo menos um produto."] };

  const delimiter = (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ";" : ",";
  const headers = splitCsvLine(lines[0], delimiter);
  const rows = [];
  const errors = [];

  lines.slice(1).forEach((line, index) => {
    const values = splitCsvLine(line, delimiter);
    const raw = Object.fromEntries(headers.map((header, cellIndex) => [header, values[cellIndex] || ""]));
    const name = getCell(raw, ["nome", "produto", "name"]).trim();
    if (!name) {
      errors.push(`Linha ${index + 2}: produto sem nome.`);
      return;
    }

    rows.push({
      name,
      category: getCell(raw, ["categoria", "category"]).trim() || guessCategory(name) || "Geral",
      price: parseMoneyInput(getCell(raw, ["preço", "preço_venda", "valor", "price"])),
      cost: parseMoneyInput(getCell(raw, ["custo", "cost"])),
      minStock: Number(getCell(raw, ["estoque_mínimo", "mínimo", "min_stock", "minStock"]) || defaultMinStock || 0),
      stock: Number(getCell(raw, ["estoque_atual", "estoque", "quantidade", "stock"]) || 0),
      barcode: getCell(raw, ["código_barras", "código", "barcode", "ean"]).trim(),
      sku: getCell(raw, ["sku", "código_interno"]).trim(),
      unit: getCell(raw, ["unidade", "unit"]).trim() || "un",
      active: normalize(getCell(raw, ["status", "ativo"])) !== "inativo",
      ncm: getCell(raw, ["ncm"]).trim(),
      cfop: getCell(raw, ["cfop"]).trim(),
      expirationDate: getCell(raw, ["data_validade", "validade", "expiration_date"]).trim(),
      expiryDiscountPercent: Number(getCell(raw, ["desconto_validade", "desconto", "expiry_discount_percent"]) || 0),
      expiryDiscountDaysBefore: Number(getCell(raw, ["dias_para_desconto_validade", "dias_desconto_validade", "expiry_discount_days_before"]) || 30),
    });
  });

  return { rows, errors };
}

async function confirmImport(rows) {
  let created = 0;
  let updated = 0;
  let skipped = 0;
  const failures = [];
  const knownProducts = [...loadState().products];
  const maxProducts = planLimit(loadState(), "maxProducts");

  for (const row of rows) {
    const existing = row.barcode
      ? knownProducts.find((product) => product.barcode === row.barcode)
      : knownProducts.find((product) => normalize(product.name) === normalize(row.name));

    if (!existing && knownProducts.length >= maxProducts) {
      skipped++;
      continue;
    }

    const result = await saveProductToSupabase(row, existing?.id || null);
    if (!result.ok) {
      failures.push(`${row.name}: ${result.message}`);
      continue;
    }

    if (existing) {
      Object.assign(existing, result.product);
      updated++;
    } else {
      knownProducts.unshift(result.product);
      created++;
    }
  }

  updateState((state) => {
    addAudit(state, "Importação de estoque", `${created} criados, ${updated} atualizados, ${skipped} ignorados`);
  });

  if (failures.length) {
    toast(`Importação parcial: ${created} criados, ${updated} atualizados. Verifique ${failures.length} itens.`, "warning");
  } else if (skipped) {
    toast(`${created} criados, ${updated} atualizados, ${skipped} ignorados pelo limite do plano.`, "warning");
  } else {
    toast(`${created} produtos importados, ${updated} atualizados.`);
  }
}

function openImportPreview(rows, errors = []) {
  const modal = document.createElement("div");
  modal.className = "payment-modal";
  modal.innerHTML = `
    <div class="payment-panel import-panel">
      <span class="eyebrow">Migração de estoque</span>
      <h2>Revisar importação</h2>
      ${
        errors.length
          ? `<div class="alert-box"><strong>Avisos encontrados</strong>${errors
              .slice(0, 4)
              .map((error) => `<p>${escapeHtml(error)}</p>`)
              .join("")}</div>`
          : ""
      }
      <p class="muted">Produtos com mesmo código de barras serão atualizados. Os demais serão criados.</p>
      <div class="table-wrap import-table">
        <table>
          <thead><tr><th>Produto</th><th>Categoria</th><th>Venda</th><th>Custo</th><th>Estoque</th><th>Código</th></tr></thead>
          <tbody>
            ${rows
              .slice(0, 12)
              .map(
                (row) => `
                  <tr>
                    <td>${escapeHtml(row.name)}</td>
                    <td>${escapeHtml(row.category)}</td>
                    <td>${money(row.price)}</td>
                    <td>${money(row.cost)}</td>
                    <td>${row.stock}</td>
                    <td>${escapeHtml(row.barcode || "Sem código")}</td>
                  </tr>
                `
              )
              .join("")}
          </tbody>
        </table>
      </div>
      <small class="muted">${rows.length} produtos prontos para importar.</small>
      <div class="form-actions">
        <button class="button ghost" type="button" data-close-import>Cancelar</button>
        <button class="button primary" type="button" data-confirm-import ${rows.length ? "" : "disabled"}>Confirmar importação</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  modal.querySelector("[data-close-import]").addEventListener("click", () => modal.remove());
  modal.querySelector("[data-confirm-import]")?.addEventListener("click", async (event) => {
    event.currentTarget.disabled = true;
    event.currentTarget.textContent = "Importando...";
    await confirmImport(rows);
    modal.remove();
  });
}

function productForm(state) {
  const editing = state.products.find((product) => product.id === editingId);
  const limitReached = !editing && isPlanLimitReached(state, "maxProducts", state.products.length);
  return `
    <form id="product-form" class="panel form-panel">
      <div class="section-head">
        <div>
          <span class="eyebrow">${editing ? "Editar" : "Novo produto"}</span>
          <h2>${editing ? escapeHtml(editing.name) : "Cadastrar produto"}</h2>
          <small class="muted">Uso do plano: ${planUsageText(state.products.length, state, "maxProducts")} produtos</small>
        </div>
        <button class="button soft" type="button" data-scan-product>${icon("scan", 18)} Escanear Código</button>
      </div>
      ${
        limitReached
          ? `<div class="limit-alert">
              <strong>Limite de produtos atingido</strong>
              <span>Seu plano permite até ${planLimitText(state, "maxProducts")} produtos. Exclua um produto ou altere o plano para continuar cadastrando.</span>
            </div>`
          : ""
      }
      <div class="form-grid">
        <label>Produto
          <input name="name" required value="${escapeHtml(editing?.name || "")}" placeholder="Ex: Produto 500g" />
        </label>
        <label>Categoria
          <input name="category" value="${escapeHtml(editing?.category || "")}" placeholder="Mercado, limpeza, vestuario..." />
        </label>
        <label>SKU / código interno
          <input name="sku" value="${escapeHtml(editing?.sku || "")}" placeholder="Opcional. Se deixar vazio, o ESTOQ cria automaticamente." />
        </label>
        <label>Unidade
          <select name="unit">
            ${["un", "kg", "g", "l", "ml", "cx", "pct", "m"].map((unit) => `<option value="${unit}" ${(editing?.unit || "un") === unit ? "selected" : ""}>${unit}</option>`).join("")}
          </select>
        </label>
        <label>Preço de venda
          <input name="price" class="money-field" inputmode="decimal" value="${editing ? moneyInputValue(editing.price) : ""}" placeholder="R$ 0,00" />
        </label>
        <label>Custo
          <input name="cost" class="money-field" inputmode="decimal" value="${editing ? moneyInputValue(editing.cost) : ""}" placeholder="R$ 0,00" />
        </label>
        <label>Margem de lucro (%)
          <input name="margin" type="number" min="0" step="0.1" value="${editing ? productMargin(editing) : ""}" placeholder="Ex: 30" />
        </label>
        <label>Estoque
          <input name="stock" type="number" min="0" value="${editing?.stock || 0}" />
        </label>
        <label>Estoque mínimo
          <input name="minStock" type="number" min="0" value="${editing?.minStock || state.settings.lowStockDefault}" />
        </label>
        <label class="span-2">Código de barras / QR
          <input name="barcode" value="${escapeHtml(editing?.barcode || scannedBarcode)}" placeholder="789..." />
        </label>
        <label>Data de validade
          <input name="expirationDate" type="date" value="${editing?.expirationDate || ""}" />
        </label>
        <label>Desconto por validade (%)
          <input name="expiryDiscountPercent" type="number" min="0" max="100" step="0.1" value="${editing?.expiryDiscountPercent || ""}" placeholder="Ex: 20" />
        </label>
        <label>Aplicar desconto quando faltar até (dias para vencer)
          <input name="expiryDiscountDaysBefore" type="number" min="0" max="3650" step="1" value="${editing?.expiryDiscountDaysBefore ?? 30}" placeholder="Ex: 30" />
        </label>
        <div class="span-2 info-box validity-price-preview" data-validity-price-preview>
          <strong>Preço com desconto</strong>
          <p>${validityDiscountPreviewText(editing)}</p>
        </div>
        <label>Status
          <select name="active">
            <option value="true" ${editing?.active === false ? "" : "selected"}>Ativo</option>
            <option value="false" ${editing?.active === false ? "selected" : ""}>Inativo</option>
          </select>
        </label>
        <details class="span-2 product-advanced-fields">
          <summary>Campos fiscais opcionais</summary>
          <div class="form-grid">
            <label>NCM
              <input name="ncm" value="${escapeHtml(editing?.ncm || "")}" placeholder="Opcional para uso futuro" />
            </label>
            <label>CFOP
              <input name="cfop" value="${escapeHtml(editing?.cfop || "")}" placeholder="Opcional para uso futuro" />
            </label>
          </div>
          <small class="muted">Use apenas se sua empresa já trabalha com dados fiscais. Na Fase 1, o ESTOQ não emite nota fiscal real.</small>
        </details>
      </div>
      <div class="form-actions">
        ${editing ? '<button class="button ghost" type="button" data-cancel-edit>Cancelar</button>' : ""}
        <button class="button primary" type="submit" ${limitReached ? "disabled" : ""}>${editing ? "Salvar produto" : "Adicionar produto"}</button>
      </div>
    </form>
  `;
}

function productList(state, user, canEditProducts = true) {
  const products = productsForCurrentFilter(state);
  const canImportExport = canEditProducts && hasPlanFeature(state, "importExport");
  const canViewSensitiveProductData = hasPermission(user, "manageProducts");
  const hideFinancialValues = Boolean(state.settings.hideValues || !hasPermission(user, "viewFinancialValues"));

  return `
    <section class="panel">
      <div class="section-head">
        <div>
          <span class="eyebrow">Catálogo</span>
          <h2>Produtos</h2>
        </div>
        ${
          canImportExport
            ? `<div class="product-tools">
                <button class="button soft" type="button" data-download-template>Modelo CSV</button>
                <button class="button soft" type="button" data-export-products>Exportar planilha</button>
                <button class="button primary" type="button" data-open-import>Importar estoque</button>
                <input id="stock-import-file" type="file" accept=".csv,text/csv" hidden />
              </div>`
            : ""
        }
      </div>
      <input class="search-input table-search" id="product-search" placeholder="Buscar produto ou código" value="${escapeHtml(productQuery)}" />
      <div class="product-grid">
        ${products
          .map((product) => {
            const validity = productValidity(product);
            const discount = productDiscountPercent(product);
            const effectivePrice = effectiveProductPrice(product);
            return `
              <article class="product-card" data-product-card data-search="${escapeHtml(productSearchText(product))}">
                <div>
                  <span class="badge ${product.stock <= product.minStock ? "danger" : "success"}">
                    ${product.stock <= product.minStock ? "baixo" : "ok"}
                  </span>
                  <span class="badge ${validity.tone === "neutral" ? "success" : validity.tone}">${validity.label}</span>
                  <h3>${escapeHtml(product.name)}</h3>
                  <p>${escapeHtml(product.category)} · ${escapeHtml(product.sku || "sem SKU")} · ${escapeHtml(product.barcode || "sem código")}</p>
                </div>
                <div class="product-meta">
                  <strong>${displayMoney(effectivePrice, hideFinancialValues)}</strong>
                  ${discount ? `<small class="muted">Original: ${displayMoney(product.price, hideFinancialValues)} · ${discount}% off</small>` : ""}
                  <span>${product.stock} ${escapeHtml(product.unit || "un")}</span>
                </div>
                ${
                  canViewSensitiveProductData
                    ? `<div class="product-margin">
                        <span>Margem</span>
                        <strong>${product.cost ? Math.round(((Number(product.price || 0) - Number(product.cost || 0)) / Number(product.cost || 1)) * 100) : 0}%</strong>
                        <small>${product.active === false ? "Inativo" : "Ativo"}</small>
                      </div>`
                    : `<div class="product-margin">
                        <span>Status</span>
                        <strong>${product.active === false ? "Inativo" : "Ativo"}</strong>
                        <small>${product.stock} ${escapeHtml(product.unit || "un")}</small>
                      </div>`
                }
                ${
                  canEditProducts
                    ? `<div class="card-actions">
                        <button class="icon-button" data-edit-product="${escapeHtml(product.id)}" title="Editar">${icon("edit", 18)}</button>
                        <button class="icon-button danger" data-delete-product="${escapeHtml(product.id)}" title="Excluir">${icon("trash", 18)}</button>
                      </div>`
                    : ""
                }
              </article>
            `;
          })
            .join("")}
        <div id="product-empty-state" class="empty-state compact-empty" ${products.length ? "hidden" : ""}>Nenhum produto encontrado.</div>
      </div>
    </section>
  `;
}

function wireProducts() {
  const state = loadState();
  const user = state.users.find((item) => item.id === state.session);
  const canEditProducts = hasPermission(user, "manageProducts");
  const form = document.getElementById("product-form");
  const search = document.getElementById("product-search");
  const importFile = document.getElementById("stock-import-file");
  const nameInput = form?.querySelector('[name="name"]');
  const categoryInput = form?.querySelector('[name="category"]');
  const barcodeInput = form?.querySelector('[name="barcode"]');
  let categoryTouched = Boolean(categoryInput?.value);

  syncProductsFromSupabase().then((result) => {
    if (!result.ok && !syncWarningShown) {
      syncWarningShown = true;
      toast(`Produtos ainda não sincronizaram: ${result.message}`, "warning");
    }
  });

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitButton = form.querySelector('button[type="submit"]');
    const originalSubmitText = submitButton?.textContent || "";
    if (!canEditProducts) {
      toast("Seu usuário pode consultar produtos, mas não pode alterar cadastro.", "danger");
      return;
    }
    if (!editingId && isPlanLimitReached(state, "maxProducts", state.products.length)) {
      toast(`Seu plano permite até ${planLimitText(state, "maxProducts")} produtos.`, "danger");
      return;
    }
    const data = formData(form);
    const payload = {
      name: data.name?.trim(),
      category: data.category?.trim() || guessCategory(data.name) || "Geral",
      sku: data.sku?.trim() || autoSku(state, data.name, data.category),
      unit: data.unit || "un",
      price: parseMoneyInput(data.price),
      cost: parseMoneyInput(data.cost),
      stock: Number(data.stock || 0),
      minStock: Number(data.minStock || state.settings.lowStockDefault || 0),
      barcode: data.barcode?.trim(),
      active: data.active === "true",
      ncm: data.ncm?.trim(),
      cfop: data.cfop?.trim(),
      expirationDate: data.expirationDate || "",
      expiryDiscountPercent: Number(data.expiryDiscountPercent || 0),
      expiryDiscountDaysBefore: Math.min(3650, Math.max(0, Number(data.expiryDiscountDaysBefore ?? 30))),
    };

    if (!payload.name) {
      toast("Informe o nome do produto.", "danger");
      return;
    }

    if (submitButton) {
      submitButton.disabled = true;
      submitButton.textContent = "Salvando...";
    }

    const result = await saveProductToSupabase(payload, editingId);
    if (submitButton) {
      submitButton.disabled = false;
      submitButton.textContent = originalSubmitText;
    }

    if (!result.ok) {
      toast(result.message, "danger");
      return;
    }

    await syncProductsFromSupabase({ force: true });

    updateState((state) => {
      addAudit(state, editingId ? "Produto atualizado" : "Produto criado", payload.name);
    });

    toast(editingId ? "Produto atualizado." : "Produto cadastrado.");
    editingId = null;
    scannedBarcode = "";
  });

  nameInput?.addEventListener("input", () => {
    if (categoryTouched) return;
    const category = guessCategory(nameInput.value);
    if (category && categoryInput) categoryInput.value = category;
  });

  categoryInput?.addEventListener("input", () => {
    categoryTouched = true;
  });

  form?.querySelectorAll(".money-field").forEach((input) => {
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") event.preventDefault();
    });
    input.addEventListener("focus", () => {
      input.value = String(parseMoneyInput(input.value) || "").replace(".", ",");
    });
    input.addEventListener("blur", () => {
      input.value = moneyInputValue(parseMoneyInput(input.value));
    });
  });

  const priceInput = form?.querySelector('[name="price"]');
  const costInput = form?.querySelector('[name="cost"]');
  const marginInput = form?.querySelector('[name="margin"]');
  const discountInput = form?.querySelector('[name="expiryDiscountPercent"]');
  const discountDaysInput = form?.querySelector('[name="expiryDiscountDaysBefore"]');
  const expirationInput = form?.querySelector('[name="expirationDate"]');
  const discountPreview = form?.querySelector("[data-validity-price-preview] p");
  const updatePriceByMargin = () => {
    const cost = parseMoneyInput(costInput?.value);
    const margin = Number(marginInput?.value || 0);
    if (!cost || !margin || !priceInput) return;
    priceInput.value = moneyInputValue(cost * (1 + margin / 100));
  };
  marginInput?.addEventListener("input", updatePriceByMargin);
  costInput?.addEventListener("blur", updatePriceByMargin);

  const updateDiscountPreview = () => {
    if (!discountPreview) return;
    const basePrice = parseMoneyInput(priceInput?.value);
    const discount = Math.min(100, Math.max(0, Number(discountInput?.value || 0)));
    if (!basePrice || !discount) {
      discountPreview.textContent = "Informe um desconto para calcular o novo preço automaticamente.";
      return;
    }
    discountPreview.textContent = validityDiscountPreviewText({
      price: basePrice,
      expirationDate: expirationInput?.value || "",
      expiryDiscountPercent: discount,
      expiryDiscountDaysBefore: Number(discountDaysInput?.value ?? 30),
    });
  };
  priceInput?.addEventListener("blur", updateDiscountPreview);
  discountInput?.addEventListener("input", updateDiscountPreview);
  discountDaysInput?.addEventListener("input", updateDiscountPreview);
  expirationInput?.addEventListener("change", updateDiscountPreview);

  search?.addEventListener("input", (event) => {
    productQuery = event.target.value;
    filterProductCards(productQuery);
  });
  filterProductCards(productQuery);

  document.querySelector("[data-download-template]")?.addEventListener("click", downloadCsvTemplate);
  document.querySelector("[data-export-products]")?.addEventListener("click", downloadProductsCsv);

  document.querySelector("[data-open-import]")?.addEventListener("click", () => {
    importFile?.click();
  });

  importFile?.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const { rows, errors } = parseImportCsv(text, loadState().settings.lowStockDefault);
    openImportPreview(rows, errors);
    importFile.value = "";
  });

  document.querySelectorAll("[data-edit-product]").forEach((button) => {
    button.addEventListener("click", () => {
      editingId = button.dataset.editProduct;
      window.dispatchEvent(new CustomEvent("state:changed"));
    });
  });

  document.querySelectorAll("[data-delete-product]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!canEditProducts) {
        toast("Seu usuário não pode excluir produtos.", "danger");
        return;
      }
      const result = await deleteProductFromSupabase(button.dataset.deleteProduct);
      if (!result.ok) {
        toast(result.message, "danger");
        return;
      }
      toast("Produto removido.", "warning");
    });
  });

  document.querySelector("[data-cancel-edit]")?.addEventListener("click", () => {
    editingId = null;
    window.dispatchEvent(new CustomEvent("state:changed"));
  });

  bindTouchAction(document.querySelector("[data-scan-product]"), () => {
    openScanner(
      async (code) => {
        const barcode = String(code || "").trim();
        const result = await findProductByBarcodeInSupabase(barcode);
        scannedBarcode = barcode;
        productQuery = barcode;

        if (barcodeInput) barcodeInput.value = barcode;
        if (!result.ok) {
          toast(result.message, "danger");
          return;
        }

        const product = result.product;
        if (product) {
          editingId = product.id;
          toast("Produto já cadastrado.");
          window.dispatchEvent(new CustomEvent("state:changed"));
          return;
        }

        toast("Código carregado. Complete o cadastro do produto.");
      },
      {
        title: "Escanear código do produto",
        message: "Aponte para o código de barras ou QR Code. Se o produto existir, ele será aberto para edição.",
        submitLabel: "Usar no cadastro",
      }
    );
  });
}

export function renderProducts() {
  const state = loadState();
  const user = state.users.find((item) => item.id === state.session);
  const canEditProducts = hasPermission(user, "manageProducts");
  queueMicrotask(wireProducts);
  return `
    <div class="split-layout">
      ${
        canEditProducts
          ? productForm(state)
          : `<section class="panel">
              <div class="section-head">
                <div>
                  <span class="eyebrow">Consulta</span>
                  <h2>Produtos liberados para venda</h2>
                </div>
              </div>
              <div class="info-box">
                <strong>Acesso de caixa</strong>
                <p>Este usuário pode consultar produtos e vender, mas não pode alterar preço, custo ou estoque.</p>
              </div>
            </section>`
      }
      ${productList(state, user, canEditProducts)}
    </div>
  `;
}
