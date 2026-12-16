# Checklist final de lancamento do ESTOQ

Data da revisao: 17/06/2026

Este checklist separa o que ja foi verificado tecnicamente do que precisa ser testado manualmente antes de vender o SaaS.

## 1. Verificado pelo Codex

- [x] Codigo principal do app passou no check de sintaxe.
- [x] Git esta limpo, exceto a pasta local `backups/`, que nao deve ir para o Git.
- [x] Landing e App estao vinculados aos projetos corretos da Vercel:
  - `landing/` -> `estoq-landing`
  - raiz e `app/` -> `estoq`
- [x] Dominios esperados:
  - Landing: `https://estoqq.com.br`
  - App: `https://app.estoqq.com.br`
- [x] Arquivos atuais nao contem chave real da Wiven ou URL de banco exposta.
- [x] As chaves sensiveis aparecem apenas como nomes de variaveis de ambiente.
- [x] Supabase esta com RLS ativo nas tabelas principais auditadas:
  - `companies`
  - `company_users`
  - `products`
  - `customers`
  - `suppliers`
  - `sales`
  - `sale_items`
  - `stock_movements`
  - `cash_movements`
  - `accounts_receivable`
- [x] A migracao mais recente aplicada no Supabase inclui a leitura correta do catalogo por cargo.
- [x] Funcoes Edge do Supabase estao ativas:
  - `create-checkout-session`
  - `create-portal-session`
  - `sync-checkout-session`
  - `sync-subscription-status`
  - `create-internal-employee`
  - `wiven-webhook`
- [x] Webhook da Wiven esta sem JWT, como esperado para receber eventos externos da Wiven.
- [x] Demais Edge Functions exigem autenticacao.
- [x] Vercel nao apresentou erro fatal ou erro de runtime nas ultimas 24 horas nos projetos verificados.
- [x] Paginas legais existem e usam o e-mail oficial `estoqq.app@gmail.com`.
- [x] Dono e gerente possuem regras diferentes para equipe.
- [x] Vendedor puro nao deve finalizar venda pelo backend.
- [x] Caixa e vendedor/caixa podem finalizar venda.
- [x] Apenas dono deve gerenciar assinatura pela interface e regras do app.

## 2. Pontos de atencao

- [ ] Existe um arquivo local `backups/estoq-pre-migration.sql` com 0 bytes. Ele nao e um backup valido.
- [ ] O backup local de banco completo depende de Docker funcionando ou do backup automatico do plano Pro do Supabase.
- [ ] A Wiven CLI nao estava disponivel no ambiente do Codex durante esta checagem, entao a conferencia de produtos, prices e webhooks precisa ser feita no painel da Wiven ou no seu PowerShell.
- [ ] O Pix nao aparece como forma de pagamento ativa na configuracao atual da Wiven. Hoje o checkout deve funcionar com cartao, Apple Pay, Google Pay e Link.
- [ ] Se alguma chave `sk_live` antiga ja foi exposta em conversa, print ou historico publico, ela deve permanecer revogada na Wiven.

## 3. Testes manuais obrigatorios antes de vender

### Cadastro e assinatura

- [ ] Abrir `https://estoqq.com.br`.
- [ ] Clicar em um plano.
- [ ] Criar uma conta nova.
- [ ] Confirmar que o usuario nao usa recursos premium sem assinatura/trial ativo.
- [ ] Confirmar se a tela de pagamento abre corretamente.
- [ ] Fazer assinatura real de baixo valor ou teste controlado.
- [ ] Confirmar no Wiven se a assinatura aparece com o cliente correto.
- [ ] Confirmar no ESTOQ se o plano fica ativo.
- [ ] Cancelar a assinatura pelo portal.
- [ ] Confirmar se o plano premium fica bloqueado depois do cancelamento/termino do periodo.

### Dono

- [ ] Dono acessa todas as areas.
- [ ] Dono cadastra produto.
- [ ] Dono edita produto.
- [ ] Dono movimenta estoque.
- [ ] Dono cria gerente, caixa, vendedor/caixa e vendedor.
- [ ] Dono altera cargo de funcionario.
- [ ] Dono bloqueia e remove funcionario.
- [ ] Dono acessa assinatura.

### Gerente

- [ ] Gerente visualiza produtos.
- [ ] Gerente cadastra produto.
- [ ] Gerente movimenta estoque.
- [ ] Gerente cria caixa, vendedor/caixa e vendedor.
- [ ] Gerente nao altera o dono.
- [ ] Gerente nao remove o dono.
- [ ] Gerente nao cria outro gerente.
- [ ] Gerente nao acessa assinatura.

### Caixa

- [ ] Caixa acessa venda.
- [ ] Caixa finaliza venda.
- [ ] Caixa acessa caixa.
- [ ] Caixa acessa clientes.
- [ ] Caixa nao acessa assinatura.
- [ ] Caixa nao acessa ajustes criticos de equipe.
- [ ] Caixa nao altera estoque diretamente, se essa for a regra desejada.

### Vendedor/caixa

- [ ] Vendedor/caixa acessa venda.
- [ ] Vendedor/caixa finaliza venda.
- [ ] Vendedor/caixa aparece no historico da venda.
- [ ] Vendedor/caixa nao acessa assinatura.
- [ ] Vendedor/caixa nao altera cargos.

### Vendedor

- [ ] Vendedor acessa produtos para consulta.
- [ ] Vendedor acessa clientes.
- [ ] Vendedor nao finaliza venda.
- [ ] Vendedor nao acessa caixa.
- [ ] Vendedor nao acessa estoque.
- [ ] Vendedor nao acessa assinatura.
- [ ] Vendedor nao acessa ajustes criticos.

### Multiempresa

- [ ] Criar Empresa A com um produto e cliente.
- [ ] Criar Empresa B com outro produto e cliente.
- [ ] Logado na Empresa A, confirmar que nao ve dados da Empresa B.
- [ ] Logado na Empresa B, confirmar que nao ve dados da Empresa A.

### Produtos, estoque e venda

- [ ] Cadastrar produto com unidade `kg`.
- [ ] Conferir se aparece como `kg` em Produtos, Venda e Estoque.
- [ ] Cadastrar produto com unidade `un`.
- [ ] Conferir se aparece como `un` em todas as telas.
- [ ] Fazer venda com desconto.
- [ ] Confirmar se o total final desconta corretamente.
- [ ] Confirmar se o estoque baixa corretamente.
- [ ] Confirmar se o vendedor/caixa responsavel aparece no historico.
- [ ] Editar cliente com dado incorreto.
- [ ] Confirmar se a alteracao aparece na venda e no cadastro.

### Mobile

- [ ] Abrir no celular.
- [ ] Testar login.
- [ ] Testar produtos.
- [ ] Testar venda.
- [ ] Testar leitor de codigo.
- [ ] Testar clientes.
- [ ] Confirmar que menus e tabelas nao quebram.

## 4. Recomendado antes do primeiro cliente pagante

- [ ] Usar Supabase Pro para backup automatico.
- [ ] Ativar Leaked Password Protection se o plano permitir.
- [ ] Manter Web Analytics ativo na Vercel.
- [ ] Manter Speed Insights em pelo menos um projeto, preferencialmente a Landing no plano Hobby.
- [ ] Revisar eventos do webhook da Wiven apos cada compra/cancelamento.
- [ ] Fazer um backup manual do codigo:
  - GitHub atualizado.
  - ZIP local fora da pasta do projeto.
  - Backup do banco pelo Supabase Pro ou dump valido.
- [ ] Guardar as chaves somente em Vercel/Supabase/Wiven, nunca no GitHub.

## 5. Parecer

O ESTOQ esta bem mais perto de venda do que antes. O ponto mais importante agora nao e criar novas funcionalidades, e sim validar o fluxo inteiro com usuarios reais de teste: dono, gerente, caixa, vendedor/caixa e vendedor.

Minha recomendacao: vender primeiro para poucos clientes controlados, acompanhar de perto por 7 a 15 dias, e so depois escalar campanha.
