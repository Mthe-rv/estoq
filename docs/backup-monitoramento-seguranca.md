# Operacao segura do ESTOQ

Este documento define o processo minimo para operar o ESTOQ com clientes reais.

## Backup

### Rotina diaria

1. Conferir se o projeto Supabase de producao esta ativo e saudavel.
2. Exportar o banco antes de qualquer migration importante:

```powershell
cd "C:\Users\Matheus\OneDrive\Área de Trabalho\controle-facil"
npx.cmd supabase db dump --project-ref SEU_PROJECT_REF --file ".\backups\estoq-pre-migration.sql"
```

3. Guardar o arquivo fora do computador local, em local protegido.
4. Nunca enviar backup para GitHub.

### Antes de atualizar producao

1. Fazer backup.
2. Rodar os checks de seguranca em `scripts/security-regression-checks.sql`.
3. Aplicar migration.
4. Rodar os checks novamente.
5. Testar login, cadastro, venda, caixa, funcionario e assinatura.

### Restauracao

Em caso de desastre:

1. Pausar novas alteracoes no sistema.
2. Baixar o backup escolhido.
3. Restaurar em um projeto/branch de teste primeiro.
4. Validar login, empresas, produtos, vendas, clientes e assinatura.
5. Restaurar producao somente depois da validacao.

## Monitoramento

### Vercel

Verificar:

- Deployments com erro.
- Runtime Logs do projeto `estoq`.
- Runtime Logs do projeto `estoq-landing`.
- Web Analytics e Speed Insights, quando habilitados.

Eventos criticos:

- Erro 500.
- Build falhando.
- Picos de requests.
- Falha em rota de login/cadastro.

### Supabase

Verificar:

- Authentication logs.
- Edge Function logs.
- Database logs.
- Advisors de Security e Performance.

Alertas criticos:

- Erro em `create-checkout-session`.
- Erro em `wiven-webhook`.
- Erro em `create-internal-employee`.
- Falhas repetidas de login.
- Policy/RLS alterada.

### Wiven

Verificar:

- Webhook delivery.
- Eventos `checkout.session.completed`.
- Eventos `customer.subscription.updated`.
- Eventos `invoice.payment_failed`.
- Cancelamentos.

Depois de qualquer mudanca em Wiven:

1. Fazer checkout real ou teste controlado.
2. Confirmar assinatura no Wiven.
3. Confirmar `subscription_status`, `wiven_subscription_id`, `wiven_offer_code` no Supabase.
4. Cancelar e confirmar bloqueio/estado correto.

## Configuracoes obrigatorias do Supabase Auth

Ativar no painel:

- Authentication > Security > Prevent use of leaked passwords.
- Authentication > URL Configuration:
  - Site URL: `https://app.estoqq.com.br`
  - Redirect URLs:
    - `https://app.estoqq.com.br/**`
    - `https://estoqq.com.br/**`

Esta configuracao nao fica versionada por migration SQL. Deve ser conferida no painel antes de lancar.

## Politica de permissao por cargo

- Dono: acesso total.
- Gerente: operacao completa, sem assinatura e sem configuracoes criticas do dono.
- Caixa: vendas, clientes e caixa.
- Vendedor: vendas e clientes.

Qualquer mudanca de permissao deve ser feita primeiro no banco/RLS, depois na interface.

## LGPD

Dados sensiveis existentes:

- CPF/CNPJ.
- Nome.
- Telefone.
- E-mail.
- Endereco.
- Historico de compra/venda.

Requisitos antes de escala:

- Processo de exclusao de dados.
- Processo de exportacao de dados.
- Canal de contato: `estoqq.app@gmail.com`.
- Registro de incidentes.
- Retencao de logs definida.

