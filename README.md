# ESTOQ — Gestão de estoque, vendas e caixa para pequeno comércio

Sistema web (SaaS) que eu desenvolvi para pequenos comércios controlarem **produtos, estoque, vendas, caixa, clientes e fornecedores** em um só lugar, pelo computador ou pelo celular.

O projeto saiu do zero até a publicação em produção, com landing page, app, login, cobrança por assinatura e controle de permissões por cargo.

![Dashboard](landing/assets/screens/dashboard.png)

---

## Funcionalidades

- **Produtos**: cadastro com unidade (`un`/`kg`), código de barras e validade, com **desconto automático para produtos perto do vencimento**
- **Leitor de código de barras pela câmera** do celular, sem precisar de leitor físico
- **Vendas / PDV**: carrinho, desconto, formas de pagamento e registro do vendedor, com comissão
- **Caixa**: abertura, fechamento e movimentações
- **Estoque**: entradas, saídas e histórico de movimentações
- **Clientes e fornecedores**: cadastro com busca de endereço pelo CEP (ViaCEP)
- **Relatórios e dashboard**: vendas, financeiro e produtos
- **Módulo fiscal** (base)
- **Equipe com cargos**: dono, gerente, caixa, vendedor/caixa e vendedor, cada cargo com permissões diferentes
- **Multiempresa**: uma conta pode gerenciar mais de uma empresa, com os dados totalmente isolados entre elas
- **Assinatura**: planos Essencial, Profissional e Premium, com período de teste e liberação automática via webhook de pagamento
- **Auditoria**: as alterações importantes ficam registradas automaticamente
- **PWA**: dá para instalar no celular como aplicativo

## Tecnologias

| Camada | Tecnologia |
|---|---|
| Frontend | HTML, CSS e JavaScript puro (ES Modules), SPA com rotas próprias, PWA |
| Backend | [Supabase](https://supabase.com): PostgreSQL, Auth, Row Level Security, funções RPC |
| Serverless | Supabase Edge Functions (Deno + TypeScript) |
| Pagamentos | Integração por webhook com a plataforma de pagamento |
| Deploy | Vercel, com headers de segurança e Content Security Policy |
| Outros | html5-qrcode (leitura de código de barras), ViaCEP |

## Arquitetura

```
landing/            → site de vendas, páginas legais (termos, privacidade, reembolso)
app/                → aplicação (SPA)
  assets/js/        → camada de API (products, sales, inventory, team...), estado e rotas
  assets/js/views/  → telas (dashboard, venda, caixa, estoque, relatórios...)
supabase/
  migrations/       → ~60 migrations SQL versionadas (schema, regras e segurança)
  functions/        → Edge Functions (webhook de pagamento, criação de funcionário)
docs/               → auditoria de segurança, backup e checklist de lançamento
scripts/            → scripts SQL de manutenção e testes de regressão de segurança
```

## Segurança

Segurança foi um foco do projeto desde o começo:

- **Row Level Security (RLS)** em todas as tabelas principais: cada empresa só enxerga os próprios dados
- **As permissões são validadas no banco**, não só na interface. Por exemplo, o vendedor não consegue finalizar uma venda nem chamando a API direto
- Funções `SECURITY DEFINER` revisadas, com `search_path` fixo
- Webhook com validação de token e comparação em tempo constante, além de proteção contra eventos duplicados
- Chaves e segredos apenas em variáveis de ambiente, nunca no código
- Headers de segurança e CSP restritiva no deploy
- Scripts SQL de regressão para checar as permissões depois de cada mudança

## Telas

| Vendas | Produtos | Estoque |
|---|---|---|
| ![Vendas](landing/assets/screens/vendas.png) | ![Produtos](landing/assets/screens/produtos.png) | ![Estoque](landing/assets/screens/estoque.png) |

| Caixa | Clientes | Relatórios |
|---|---|---|
| ![Caixa](landing/assets/screens/caixa.png) | ![Clientes](landing/assets/screens/clientes.png) | ![Relatórios](landing/assets/screens/relatorios.png) |

## Como rodar localmente

1. Crie um projeto no [Supabase](https://supabase.com) e aplique as migrations:
   ```bash
   supabase link --project-ref SEU_PROJECT_REF
   supabase db push
   ```
2. Em `app/assets/js/supabaseConfig.js`, coloque a URL e a chave pública (*publishable key*) do seu projeto.
3. Sirva a pasta `app/` com qualquer servidor estático:
   ```bash
   cd app
   npx serve .
   ```

## O que aprendi

- Modelar um banco relacional multiempresa e proteger os dados com RLS
- Evoluir o banco em produção com migrations versionadas
- Integrar pagamentos por webhook e automatizar a liberação de planos
- Tratar segurança como requisito: permissões no backend, auditoria e testes de regressão
- Usar ferramentas de IA (Claude, Codex, Gemini) para acelerar o desenvolvimento e as revisões de código, validando o resultado

---

Desenvolvido por **Matheus Gabriel Sousa Guimarães**, estudante de Engenharia de Software (UniRV) · Rio Verde, GO
