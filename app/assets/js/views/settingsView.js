import { loadState } from "../store.js";
import { syncAuditLogsFromSupabase } from "../auditApi.js";
import { createCompanyInSupabase, updateCompanySettingsInSupabase } from "../companyApi.js?v=estoq-app-cache-v3";
import { addEmployeeInSupabase, removeEmployeeInSupabase, setEmployeeActiveInSupabase, updateEmployeeRoleInSupabase } from "../teamApi.js";
import { applyTheme, byDateDesc, canManageTeam, displayMoney, escapeHtml, formData, hasPlanFeature, isPlanLimitReached, isTrialActive, planLimitText, planUsageText, roleLabel, shortDate, subscriptionStatus, toast } from "../utils.js";

let settingsEditing = false;

function wireSettings() {
  document.querySelector("[data-edit-settings]")?.addEventListener("click", () => {
    settingsEditing = true;
    window.dispatchEvent(new CustomEvent("state:changed"));
  });

  document.getElementById("settings-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = formData(event.currentTarget);
    const button = event.currentTarget.querySelector('button[type="submit"]');
    const originalText = button?.textContent || "";

    if (button) {
      button.disabled = true;
      button.textContent = "Salvando...";
    }

    const result = await updateCompanySettingsInSupabase({
      companyName: data.companyName,
      ownerName: data.ownerName,
      currency: data.currency,
      theme: data.theme,
      pixKey: loadState().settings.pixKey || "",
    });

    if (button) {
      button.disabled = false;
      button.textContent = originalText;
    }

    if (!result.ok) {
      toast(result.message, "danger");
      return;
    }

    applyTheme(data.theme);
    settingsEditing = false;
    toast("Ajustes salvos.");
    window.dispatchEvent(new CustomEvent("state:changed"));
  });

  document.querySelector("[data-theme-preview]")?.addEventListener("change", (event) => {
    applyTheme(event.target.value);
  });

  document.getElementById("new-company-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = formData(event.currentTarget);
    const button = event.currentTarget.querySelector('button[type="submit"]');
    const originalText = button?.textContent || "";

    if (button) {
      button.disabled = true;
      button.textContent = "Criando...";
    }

    const result = await createCompanyInSupabase({
      companyName: data.companyName,
      ownerName: data.ownerName,
    });

    if (button) {
      button.disabled = false;
      button.textContent = originalText;
    }

    if (!result.ok) {
      toast(result.message, "danger");
      return;
    }

    toast("Empresa criada e selecionada.");
    event.currentTarget.reset();
    window.dispatchEvent(new CustomEvent("state:changed"));
  });

  document.getElementById("employee-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = formData(event.currentTarget);
    const state = loadState();
    const exists = state.users.some((item) => (item.username || "").toLowerCase() === data.username.toLowerCase());
    if (exists) {
      toast("Este usuário já está cadastrado.", "danger");
      return;
    }
    if (!hasPlanFeature(state, "team")) {
      toast("Cadastro de funcionários não está disponível no seu plano atual.", "danger");
      return;
    }
    if (isPlanLimitReached(state, "maxUsers", state.users.length)) {
      toast(`Seu plano permite até ${planLimitText(state, "maxUsers")} usuário(s).`, "danger");
      return;
    }

    const button = event.currentTarget.querySelector('button[type="submit"]');
    const originalText = button?.textContent || "";
    if (button) {
      button.disabled = true;
      button.textContent = "Cadastrando...";
    }

    const result = await addEmployeeInSupabase({
      name: data.name,
      username: data.username,
      password: data.password,
      role: data.role,
      commissionRate: data.commissionRate,
    });

    if (button) {
      button.disabled = false;
      button.textContent = originalText;
    }

    if (!result.ok) {
      toast(result.message, "danger");
      return;
    }

    toast("Funcionário cadastrado. Ele já pode entrar com usuário e senha.");
    event.currentTarget.reset();
    window.dispatchEvent(new CustomEvent("state:changed"));
  });

  document.querySelectorAll("[data-team-role]").forEach((select) => {
    select.addEventListener("change", async () => {
      const result = await updateEmployeeRoleInSupabase({
        memberId: select.dataset.teamRole,
        role: select.value,
      });
      if (!result.ok) {
        toast(result.message, "danger");
        window.dispatchEvent(new CustomEvent("state:changed"));
        return;
      }
      toast("Permissão atualizada.");
      window.dispatchEvent(new CustomEvent("state:changed"));
    });
  });

  document.querySelectorAll("[data-toggle-user]").forEach((button) => {
    button.addEventListener("click", async () => {
      const result = await setEmployeeActiveInSupabase({
        memberId: button.dataset.toggleUser,
        active: button.dataset.nextActive === "true",
      });
      if (!result.ok) {
        toast(result.message, "danger");
        return;
      }
      toast("Usuário atualizado.");
      window.dispatchEvent(new CustomEvent("state:changed"));
    });
  });

  document.querySelectorAll("[data-delete-user]").forEach((button) => {
    button.addEventListener("click", async () => {
      const confirmed = window.confirm("Excluir este funcionário da empresa? Ele perderá o acesso imediatamente.");
      if (!confirmed) return;

      button.disabled = true;
      const result = await removeEmployeeInSupabase({
        memberId: button.dataset.deleteUser,
      });
      button.disabled = false;

      if (!result.ok) {
        toast(result.message, "danger");
        return;
      }

      toast("Funcionário excluído.");
      window.dispatchEvent(new CustomEvent("state:changed"));
    });
  });
}


function assignableRoles(currentUser) {
  return currentUser?.role === "owner" ? ["manager", "cashier", "seller_cashier", "seller"] : ["cashier", "seller_cashier", "seller"];
}

function canEditTeamMember(currentUser, member) {
  if (member.id === currentUser.id) return false;
  if (member.role === "owner") return false;
  if (currentUser?.role === "owner") return true;
  if (currentUser?.role === "manager") return ["cashier", "seller_cashier", "seller"].includes(member.role);
  return false;
}

function roleOptions(currentUser, member) {
  return assignableRoles(currentUser)
    .map((role) => `<option value="${role}" ${member.role === role ? "selected" : ""}>${roleLabel(role)}</option>`)
    .join("");
}
function roleHelp() {
  return `
    <div class="role-summary">
      <span><strong>Proprietário:</strong> acesso total</span>
      <span><strong>Gerente:</strong> operação completa</span>
      <span><strong>Caixa:</strong> finaliza vendas e opera caixa</span>
      <span><strong>Vendedor/Caixa:</strong> atende, vende e fecha caixa</span>
      <span><strong>Vendedor:</strong> clientes e catálogo, sem finalizar venda</span>
    </div>
  `;
}

function teamPanel(state, user) {
  if (!canManageTeam(user)) return "";
  const hideFinancialValues = Boolean(state.settings.hideValues);
  const teamEnabled = hasPlanFeature(state, "team");
  const userLimitReached = isPlanLimitReached(state, "maxUsers", state.users.length);
  const sellers = state.users.filter((member) => ["seller", "seller_cashier"].includes(member.role));
  const sellerStats = sellers.map((seller) => {
    const sales = (state.sales || []).filter((sale) => sale.sellerId === seller.id && !["canceled", "refunded"].includes(sale.status));
    const total = sales.reduce((sum, sale) => sum + Number(sale.total || 0), 0);
    const commission = sales.reduce((sum, sale) => sum + Number(sale.sellerCommissionAmount || 0), 0);
    return { seller, sales, total, commission };
  });

  return `
    <section class="panel settings-card settings-team">
      <div class="section-head">
        <div>
          <span class="eyebrow">Equipe</span>
          <h2>Funcionários e permissões</h2>
        </div>
      </div>
      ${roleHelp()}
      <div class="info-box compact-head">
        <strong>Código da empresa para login: ${state.settings.companyCode || "gerado após publicar a atualização do banco"}</strong>
        <p>Funcionários entram com este código, usuário interno e senha. Não precisam usar e-mail pessoal.</p>
      </div>
      ${
        teamEnabled
          ? `${userLimitReached
              ? `<div class="limit-alert compact-head">
                  <strong>Limite de usuários atingido</strong>
                  <span>Uso atual: ${planUsageText(state.users.length, state, "maxUsers")}. Altere o plano para cadastrar mais funcionários.</span>
                </div>`
              : ""}
            <form id="employee-form" class="employee-form compact-head">
              <label>Nome do funcionário
                <input name="name" required placeholder="Ex: João do caixa" />
              </label>
              <label>Usuario de acesso
                <input name="username" required placeholder="Ex: caixa01, vendedor01, joao.silva" autocomplete="off" />
              </label>
              <label>Senha temporaria
                <input name="password" type="password" required minlength="8" placeholder="Minimo 8 caracteres" autocomplete="new-password" />
              </label>
              <label>Cargo
                <select name="role">
                  ${assignableRoles(user).map((role) => `<option value="${role}">${roleLabel(role)}</option>`).join("")}
                </select>
              </label>
              <label>Comissão %
                <input name="commissionRate" type="number" min="0" max="100" step="0.01" value="0" />
              </label>
              <button class="button primary wide" type="submit" ${userLimitReached ? "disabled" : ""}>Cadastrar</button>
              <small class="muted employee-note">Login do funcionário: código da empresa + usuário + senha. Limite: ${planUsageText(state.users.length, state, "maxUsers")} usuários.</small>
            </form>`
          : `<div class="info-box">
              <strong>Equipe indisponível neste plano</strong>
              <p>Escolha um plano superior para cadastrar gerente, caixa e vendedores.</p>
            </div>`
      }

      <div class="section-head compact-head">
        <div>
          <span class="eyebrow">Acessos</span>
          <h2>Usuários cadastrados</h2>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Nome</th><th>Usuario</th><th>Cargo</th><th>Comissao</th><th>Status</th><th>Acao</th></tr></thead>
          <tbody>
            ${state.users
              .map(
                (member) => `
                  <tr>
                    <td>${escapeHtml(member.name)}</td>
                    <td>${member.loginType === "internal" ? escapeHtml(member.username || "-") : "Proprietario"}</td>
                    <td>
                      ${
                        canEditTeamMember(user, member)
                          ? `<select data-team-role="${member.id}">${roleOptions(user, member)}</select>`
                          : roleLabel(member.role)
                      }
                    </td>
                    <td>${["seller", "seller_cashier"].includes(member.role) ? `${Number(member.commissionRate || 0).toFixed(2)}%` : "-"}</td>
                    <td><span class="badge ${member.active === false ? "warning" : member.pending ? "warning" : "success"}">${member.active === false ? "bloqueado" : member.pending ? "pendente" : "ativo"}</span></td>
                    <td>
                      ${
                        member.id === user.id
                          ? '<span class="muted">Você</span>'
                          : canEditTeamMember(user, member)
                            ? `<div class="row-actions">
                                <button class="button ghost" type="button" data-toggle-user="${member.id}" data-next-active="${member.active === false ? "true" : "false"}">${member.active === false ? "Ativar" : "Bloquear"}</button>
                                <button class="button ghost danger-text" type="button" data-delete-user="${member.id}">Excluir</button>
                              </div>`
                            : '<span class="muted">Protegido</span>'
                      }
                    </td>
                  </tr>
                `
              )
              .join("")}
          </tbody>
        </table>
      </div>

      <div class="section-head compact-head">
        <div>
          <span class="eyebrow">Vendedores</span>
          <h2>Comissão e desempenho</h2>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Vendedor</th><th>Vendas</th><th>Total vendido</th><th>Comissão</th><th>Última venda</th></tr></thead>
          <tbody>
            ${
              sellerStats
                .map(
                  (row) => `
                    <tr>
                      <td>${escapeHtml(row.seller.name)}<br><small>${Number(row.seller.commissionRate || 0).toFixed(2)}%</small></td>
                      <td>${row.sales.length}</td>
                      <td>${displayMoney(row.total, hideFinancialValues)}</td>
                      <td>${displayMoney(row.commission, hideFinancialValues)}</td>
                      <td>${row.sales[0] ? shortDate(row.sales.slice().sort(byDateDesc)[0].date) : "Sem vendas"}</td>
                    </tr>
                  `
                )
                .join("") || '<tr><td colspan="5">Nenhum vendedor cadastrado.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function advancedPanel(user) {
  if (!canManageTeam(user)) return "";
  const subscriptionAction = user?.role === "owner"
    ? `<button class="advanced-action" type="button" data-route="/subscription">
          <strong>Assinatura</strong>
          <span>Planos e limites do sistema.</span>
        </button>`
    : "";
  return `
    <section class="panel settings-card settings-advanced">
      <div class="section-head">
        <div>
          <span class="eyebrow">Avançado</span>
          <h2>Recursos extras</h2>
        </div>
      </div>
      <div class="advanced-actions">
        ${subscriptionAction}
        <button class="advanced-action" type="button" data-route="/fiscal">
          <strong>Nota Fiscal em Breve</strong>
          <span>Em preparação. Hoje funciona apenas como rascunho interno.</span>
        </button>
        <button class="advanced-action" type="button" disabled>
          <strong>API de estoque</strong>
          <span>Futuro recurso para integrar loja virtual e sistemas externos.</span>
        </button>
        <button class="advanced-action" type="button" disabled>
          <strong>Pix e maquininha automáticos</strong>
          <span>Futuro recurso. Hoje a confirmação é manual.</span>
        </button>
      </div>
    </section>
  `;
}

export function renderSettings() {
  const state = loadState();
  const disabled = settingsEditing ? "" : "disabled";
  const user = state.users.find((item) => item.id === state.session) || state.users[0];
  const canCreateCompany = hasPlanFeature(state, "multiCompany") && (subscriptionStatus(state) === "active" || isTrialActive(state));
  const companyCount = Math.max(1, state.companies?.length || 1);
  syncAuditLogsFromSupabase({ force: true }).then((result) => {
    if (result.ok && result.updated) window.dispatchEvent(new CustomEvent("state:changed"));
  });
  queueMicrotask(wireSettings);

  return `
    <div class="settings-layout">
      <form id="settings-form" class="panel form-panel settings-card settings-account">
        <div class="section-head">
          <div>
            <span class="eyebrow">Dados da empresa</span>
            <h2>Conta e preferências</h2>
          </div>
        </div>
        <div class="form-grid">
          <label class="span-2">Nome da empresa
            <input name="companyName" required value="${escapeHtml(state.settings.companyName)}" ${disabled} />
          </label>
          <label class="span-2">Responsável
            <input name="ownerName" required value="${escapeHtml(state.settings.ownerName)}" ${disabled} />
          </label>
          <label>Moeda
            <select name="currency" ${disabled}>
              <option value="BRL" ${state.settings.currency === "BRL" ? "selected" : ""}>Real brasileiro</option>
              <option value="USD" ${state.settings.currency === "USD" ? "selected" : ""}>Dólar</option>
              <option value="EUR" ${state.settings.currency === "EUR" ? "selected" : ""}>Euro</option>
            </select>
          </label>
          <label>Modo
            <select name="theme" data-theme-preview ${disabled}>
              <option value="light" ${state.settings.theme === "light" ? "selected" : ""}>Claro</option>
              <option value="dark" ${state.settings.theme === "dark" ? "selected" : ""}>Escuro</option>
            </select>
          </label>
        </div>
        <div class="form-actions">
          ${
            settingsEditing
              ? '<button class="button primary" type="submit">Salvar ajustes</button>'
              : '<button class="button soft" type="button" data-edit-settings>Alterar dados</button>'
          }
        </div>
      </form>

      ${
        canManageTeam(user)
          ? `
            <section class="panel form-panel settings-card settings-company">
              <div class="section-head">
                <div>
                  <span class="eyebrow">Empresas</span>
                  <h2>Nova empresa</h2>
                </div>
              </div>
              ${
                canCreateCompany
                  ? `<form id="new-company-form" class="inline-form">
                      <label>Nome da empresa
                        <input name="companyName" placeholder="Ex: Mercado Central" required />
                      </label>
                      <label>Nome do dono
                        <input name="ownerName" value="${escapeHtml(user.name)}" required />
                      </label>
                      <button class="button primary" type="submit">Criar empresa</button>
                    </form>
                    <div class="info-box">
                      <strong>Dados separados</strong>
                      <p>Produtos, clientes, vendas, caixa, funcionários e estoque ficam isolados por empresa. Uso: ${planUsageText(companyCount, state, "maxCompanies")} empresas.</p>
                    </div>`
                  : `<div class="info-box">
                      <strong>${hasPlanFeature(state, "multiCompany") ? "Assinatura necessária" : "Disponível no Premium"}</strong>
                      <p>${hasPlanFeature(state, "multiCompany") ? "Ative a assinatura Premium para criar várias empresas." : "Para gerenciar várias empresas no mesmo login, altere para o Premium em Minha assinatura."}</p>
                    </div>`
              }
            </section>
          `
          : ""
      }

      ${teamPanel(state, user)}

      ${advancedPanel(user)}

      <section class="panel settings-card settings-audit">
        <div class="section-head">
          <div>
            <span class="eyebrow">Auditoria</span>
            <h2>Atividades recentes</h2>
          </div>
        </div>
        <div class="list-stack">
          ${
            state.auditLogs.length
              ? state.auditLogs
                  .slice()
                  .sort(byDateDesc)
                  .slice(0, 5)
                  .map(
                    (log) => `
                      <div class="list-row">
                        <div>
                          <strong>${log.action}</strong>
                          <small>${shortDate(log.date)} - ${log.userName} - ${log.detail}</small>
                        </div>
                        <span class="badge ${log.tone === "warning" ? "warning" : "success"}">${roleLabel(log.role)}</span>
                      </div>
                    `
                  )
                  .join("")
              : '<p class="empty-state">Nenhuma atividade registrada ainda.</p>'
          }
        </div>
      </section>
    </div>
  `;
}
