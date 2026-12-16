# Checklist manual antes de vender ou atualizar o ESTOQ

## Cadastro e login

- Criar conta de dono.
- Entrar como dono.
- Sair e entrar novamente.
- Criar funcionario gerente.
- Criar funcionario caixa.
- Criar funcionario vendedor.
- Entrar com cada cargo.

## Permissoes

- Dono consegue alterar plano e dados da empresa.
- Gerente consegue operar e gerenciar funcionarios comuns.
- Gerente nao consegue alterar/remover dono.
- Caixa consegue vender, ver clientes e caixa.
- Caixa nao consegue alterar estoque, produtos ou assinatura.
- Vendedor consegue vender e acessar clientes.
- Vendedor nao consegue caixa, estoque, assinatura ou configuracoes criticas.

## Wiven

- Escolher plano na landing.
- Criar conta.
- Abrir checkout.
- Concluir assinatura.
- Confirmar no Supabase:
  - `subscription_status`
  - `wiven_transaction_id`
  - `wiven_subscription_id`
  - `wiven_offer_code`
- Cancelar assinatura.
- Confirmar que recursos premium ficam bloqueados quando o status exigir.

## Multiempresa

- Criar Empresa A.
- Criar Empresa B.
- Confirmar que produtos, clientes, vendas e caixa nao aparecem cruzados.
- Tentar usar ID de produto de outra empresa em uma venda: deve falhar.
- Tentar usar cliente de outra empresa em uma venda: deve falhar.

## Backup

- Gerar dump antes da atualizacao.
- Guardar backup fora do GitHub.
- Confirmar que o arquivo existe.
- Rodar `scripts/security-regression-checks.sql` antes e depois da migration.

