-- Reset de producao mantendo apenas a conta/empresa Demo.
-- MODO REAL: este arquivo termina com COMMIT e apaga dados que nao sao da Demo.

begin;

create temp table keep_companies(id uuid primary key) on commit drop;
insert into keep_companies(id)
values ('1453445d-915f-4c10-bc63-761bb6b4e0dc');

create temp table keep_auth_users(id uuid primary key) on commit drop;
insert into keep_auth_users(id)
select distinct user_id
from public.company_users
where company_id in (select id from keep_companies)
  and user_id is not null;

do $$
declare
  v_companies integer;
  v_users integer;
begin
  select count(*) into v_companies
  from public.companies
  where id in (select id from keep_companies)
    and name = 'Mercadinho Boa Safra';

  select count(*) into v_users from keep_auth_users;

  if v_companies <> 1 then
    raise exception 'Empresa Demo nao encontrada ou nome diferente. Reset cancelado.';
  end if;

  if v_users = 0 then
    raise exception 'Nenhum usuario Auth da Demo encontrado. Reset cancelado.';
  end if;
end $$;

create temp table disabled_subscription_lock_triggers(
  table_name text,
  trigger_name text
) on commit drop;

insert into disabled_subscription_lock_triggers(table_name, trigger_name)
select distinct event_object_table, trigger_name
from information_schema.triggers
where trigger_schema = 'public'
  and action_statement ilike '%enforce_subscription_write_lock%';

do $$
declare
  r record;
begin
  for r in select * from disabled_subscription_lock_triggers loop
    execute format('alter table public.%I disable trigger %I', r.table_name, r.trigger_name);
  end loop;
end $$;

delete from public.wiven_pending_subscriptions
where claimed_company_id is not null
  and claimed_company_id not in (select id from keep_companies);

delete from public.billing_events where company_id not in (select id from keep_companies);
delete from public.plan_feedback where company_id not in (select id from keep_companies);
delete from public.audit_logs where company_id not in (select id from keep_companies);
delete from public.fiscal_invoices where company_id not in (select id from keep_companies);
delete from public.fiscal_settings where company_id not in (select id from keep_companies);
delete from public.accounts_receivable where company_id not in (select id from keep_companies);
delete from public.cash_movements where company_id not in (select id from keep_companies);
delete from public.sale_items where company_id not in (select id from keep_companies);
delete from public.sales where company_id not in (select id from keep_companies);
delete from public.stock_movements where company_id not in (select id from keep_companies);
delete from public.purchases where company_id not in (select id from keep_companies);
delete from public.cash_closings where company_id not in (select id from keep_companies);
delete from public.product_batches where company_id not in (select id from keep_companies);
delete from public.products where company_id not in (select id from keep_companies);
delete from public.customers where company_id not in (select id from keep_companies);
delete from public.suppliers where company_id not in (select id from keep_companies);
delete from public.company_users where company_id not in (select id from keep_companies);

do $$
declare
  r record;
begin
  for r in
    select distinct c.table_schema, c.table_name
    from information_schema.columns c
    join information_schema.tables t
      on t.table_schema = c.table_schema
     and t.table_name = c.table_name
    where c.table_schema = 'public'
      and c.column_name = 'company_id'
      and t.table_type = 'BASE TABLE'
      and c.table_name <> 'companies'
    order by c.table_name
  loop
    execute format(
      'delete from %I.%I where company_id is not null and company_id not in (select id from keep_companies)',
      r.table_schema,
      r.table_name
    );
  end loop;

  for r in
    select distinct c.table_schema, c.table_name
    from information_schema.columns c
    join information_schema.tables t
      on t.table_schema = c.table_schema
     and t.table_name = c.table_name
    where c.table_schema = 'public'
      and c.column_name = 'user_id'
      and t.table_type = 'BASE TABLE'
      and c.table_name <> 'company_users'
    order by c.table_name
  loop
    execute format(
      'delete from %I.%I where user_id is not null and user_id not in (select id from keep_auth_users)',
      r.table_schema,
      r.table_name
    );
  end loop;
end $$;

delete from public.companies
where id not in (select id from keep_companies);

delete from auth.users
where id not in (select id from keep_auth_users);

do $$
declare
  r record;
begin
  for r in select * from disabled_subscription_lock_triggers loop
    execute format('alter table public.%I enable trigger %I', r.table_name, r.trigger_name);
  end loop;
end $$;

select 'companies' as area, count(*) as total from public.companies
union all select 'company_users', count(*) from public.company_users
union all select 'auth_users', count(*) from auth.users
union all select 'products', count(*) from public.products
union all select 'customers', count(*) from public.customers
union all select 'suppliers', count(*) from public.suppliers
union all select 'sales', count(*) from public.sales
union all select 'sale_items', count(*) from public.sale_items
union all select 'stock_movements', count(*) from public.stock_movements;

select id, name, owner_name, company_code, plan, subscription_status
from public.companies
order by created_at;

commit;
