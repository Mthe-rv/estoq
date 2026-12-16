# Relatorio das correcoes de seguranca - Migration 048

## Arquivo principal

- `supabase/migrations/048_security_permissions_subscription_integrity.sql`

## Objetivo

Endurecer permissao por cargo, assinatura/trial e integridade multiempresa sem refatorar o app e sem mudanca visual.

## Policies alteradas

### companies

- Membro autenticado da empresa pode ler.
- Apenas dono pode atualizar.

### company_users

- Dono e gerente podem visualizar equipe.
- Caixa/vendedor veem apenas o proprio usuario.
- Apenas dono tem policy direta de insert/update/delete.
- Operacoes de gerente sobre funcionarios continuam pelas RPCs protegidas.

### products

- Dono, gerente, caixa e vendedor podem ler produtos.
- Apenas dono/gerente podem criar, editar e excluir produtos.

### customers

- Dono, gerente, caixa e vendedor podem ler/criar/editar clientes.
- Apenas dono/gerente podem excluir clientes.

### suppliers

- Apenas dono/gerente podem ler e gerenciar fornecedores.

### sales

- Dono/gerente/caixa podem ler vendas da empresa.
- Vendedor le vendas feitas por ele.
- Dono/gerente/caixa/vendedor podem criar vendas.
- Apenas dono/gerente podem editar/excluir vendas.

### sale_items

- Segue a mesma regra de leitura da venda.
- Criacao permitida para cargos que vendem.
- Edicao/exclusao apenas dono/gerente.

### stock_movements

- Apenas dono/gerente podem ler/criar/editar/excluir movimentacoes de estoque.

### cash_movements, cash_closings, accounts_receivable

- Dono/gerente/caixa podem ler e operar caixa.
- Exclusao de movimentacao fica restrita a dono/gerente.

### product_batches

- Apenas dono/gerente.

### plan_feedback

- Corrigido uso de `auth.uid()` para reduzir alerta de performance do RLS.

## RPCs auditadas

### Mantidas

- `claim_pending_company_membership`
- `claim_pending_paid_subscription`
- `create_company_for_current_user`
- `create_company_for_owner`
- `get_reports_snapshot`
- `register_sale_cart`
- `register_stock_movement`
- `receive_account_receivable`
- `reverse_sale`
- `register_purchase`
- `create_fiscal_invoice_from_sale`
- `update_fiscal_invoice_status`
- `update_company_employee_role`
- `set_company_employee_active`
- `remove_company_employee`

### Revogadas para authenticated

- `add_company_employee`
- `register_sale`

Motivo: o app atual usa `create-internal-employee` para funcionarios internos e `register_sale_cart` para vendas. As funcoes antigas aumentavam a superficie de ataque.

## Assinatura e trial

Foi reforcada a funcao `private.is_subscription_writable`.

Permite escrita apenas quando:

- `subscription_status = active`
- ou `subscription_status = trial` com `trial_ends_at` no futuro

Bloqueia escrita quando:

- trial expirou
- assinatura cancelada
- assinatura bloqueada
- pagamento pendente/past_due

## Integridade multiempresa

Foi criada a trigger `private.enforce_company_relationships`.

Ela impede:

- venda com cliente de outra empresa
- venda com vendedor de outra empresa
- item de venda com produto de outra empresa
- movimentacao de estoque com produto de outra empresa
- produto vinculado a fornecedor de outra empresa
- conta a receber com cliente/venda de outra empresa

## Leaked password protection

Esta correcao nao e SQL. Deve ser feita no painel:

`Supabase > Authentication > Security > Prevent use of leaked passwords`

Status esperado: habilitado.

## Monitoramento

Documentado em:

- `docs/backup-monitoramento-seguranca.md`

## Testes/checks adicionados

- `scripts/security-regression-checks.sql`
- `scripts/manual-release-checklist.md`

## Riscos restantes

- Aplicar esta migration diretamente em producao deve ser feito com backup.
- Ainda falta teste automatizado real de navegador para login/cadastro/Wiven.
- Ainda falta rotina automatica de backup fora do computador local.
- Ainda falta monitoramento com alerta ativo, como Sentry ou Vercel Observability habilitado.

