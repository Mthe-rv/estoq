-- Limpeza de dados de teste do ESTOQ.
--
-- ATENCAO:
-- 1. Rode backup antes.
-- 2. Troque DEMO_EMAIL_AQUI pelo e-mail da conta demo que deve ficar.
-- 3. Este script limpa dados do banco do ESTOQ, mas NAO apaga clientes/assinaturas na Wiven.
-- 4. Este script NAO apaga usuarios em auth.users. Apague usuarios de teste pelo painel Authentication > Users.

begin;

do $$
declare
  v_demo_email text := lower(trim('DEMO_EMAIL_AQUI'));
  v_keep_count integer := 0;
begin
  if v_demo_email = 'demo_email_aqui' or v_demo_email = '' then
    raise exception 'Informe o e-mail real da conta demo antes de executar este script.';
  end if;

  create temp table keep_companies on commit drop as
  select distinct c.id
  from public.companies c
  join public.company_users cu on cu.company_id = c.id
  where cu.active = true
    and lower(coalesce(cu.email, '')) = v_demo_email;

  select count(*) into v_keep_count from keep_companies;
  if v_keep_count = 0 then
    raise exception 'Nenhuma empresa demo encontrada para o e-mail %. Nada foi apagado.', v_demo_email;
  end if;

  -- Libera apenas a limpeza administrativa. Algumas tabelas tem gatilhos que
  -- bloqueiam escrita quando a assinatura da empresa esta cancelada/bloqueada.
  update public.companies
  set subscription_status = 'trial',
      trial_ends_at = greatest(coalesce(trial_ends_at, now()), now() + interval '1 day')
  where id not in (select id from keep_companies);

  delete from public.billing_events
  where company_id is not null
    and company_id not in (select id from keep_companies);

  delete from public.wiven_pending_subscriptions
  where claimed_company_id is not null
    and claimed_company_id not in (select id from keep_companies);

  delete from public.plan_feedback
  where company_id not in (select id from keep_companies);

  delete from public.audit_logs
  where company_id not in (select id from keep_companies);

  delete from public.fiscal_invoices
  where company_id not in (select id from keep_companies);

  delete from public.fiscal_settings
  where company_id not in (select id from keep_companies);

  delete from public.accounts_receivable
  where company_id not in (select id from keep_companies);

  delete from public.cash_movements
  where company_id not in (select id from keep_companies);

  delete from public.sale_items
  where company_id not in (select id from keep_companies);

  delete from public.sales
  where company_id not in (select id from keep_companies);

  delete from public.stock_movements
  where company_id not in (select id from keep_companies);

  delete from public.purchases
  where company_id not in (select id from keep_companies);

  delete from public.cash_closings
  where company_id not in (select id from keep_companies);

  delete from public.product_batches
  where company_id not in (select id from keep_companies);

  delete from public.products
  where company_id not in (select id from keep_companies);

  delete from public.customers
  where company_id not in (select id from keep_companies);

  delete from public.suppliers
  where company_id not in (select id from keep_companies);

  delete from public.company_users
  where company_id not in (select id from keep_companies);

  delete from public.companies
  where id not in (select id from keep_companies);
end $$;

commit;
