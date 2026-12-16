alter table public.companies
  drop constraint if exists companies_subscription_status_check;

alter table public.companies
  add constraint companies_subscription_status_check
  check (subscription_status in ('trial', 'active', 'past_due', 'blocked', 'canceled'));

create or replace function private.is_subscription_writable(target_company_id uuid)
returns boolean
language sql
security definer
set search_path = public, private
stable
as $$
  select exists (
    select 1
    from public.companies
    where id = target_company_id
      and subscription_status in ('trial', 'active', 'past_due')
  )
$$;

create or replace function private.enforce_subscription_write_lock()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_company_id uuid;
begin
  if tg_op = 'DELETE' then
    v_company_id := old.company_id;
  else
    v_company_id := new.company_id;
  end if;

  if v_company_id is null then
    return coalesce(new, old);
  end if;

  if not private.is_subscription_writable(v_company_id) then
    raise exception 'Assinatura bloqueada. Regularize em Minha assinatura para continuar usando.';
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists subscription_lock_products on public.products;
create trigger subscription_lock_products
before insert or update or delete on public.products
for each row execute function private.enforce_subscription_write_lock();

drop trigger if exists subscription_lock_customers on public.customers;
create trigger subscription_lock_customers
before insert or update or delete on public.customers
for each row execute function private.enforce_subscription_write_lock();

drop trigger if exists subscription_lock_suppliers on public.suppliers;
create trigger subscription_lock_suppliers
before insert or update or delete on public.suppliers
for each row execute function private.enforce_subscription_write_lock();

drop trigger if exists subscription_lock_purchases on public.purchases;
create trigger subscription_lock_purchases
before insert on public.purchases
for each row execute function private.enforce_subscription_write_lock();

drop trigger if exists subscription_lock_sales on public.sales;
create trigger subscription_lock_sales
before insert on public.sales
for each row execute function private.enforce_subscription_write_lock();

drop trigger if exists subscription_lock_sale_items on public.sale_items;
create trigger subscription_lock_sale_items
before insert on public.sale_items
for each row execute function private.enforce_subscription_write_lock();

drop trigger if exists subscription_lock_stock_movements on public.stock_movements;
create trigger subscription_lock_stock_movements
before insert on public.stock_movements
for each row execute function private.enforce_subscription_write_lock();

drop trigger if exists subscription_lock_cash_movements on public.cash_movements;
create trigger subscription_lock_cash_movements
before insert on public.cash_movements
for each row execute function private.enforce_subscription_write_lock();

drop trigger if exists subscription_lock_receivables on public.accounts_receivable;
create trigger subscription_lock_receivables
before insert or update on public.accounts_receivable
for each row execute function private.enforce_subscription_write_lock();

drop trigger if exists subscription_lock_cash_closings on public.cash_closings;
create trigger subscription_lock_cash_closings
before insert on public.cash_closings
for each row execute function private.enforce_subscription_write_lock();

drop trigger if exists subscription_lock_fiscal_settings on public.fiscal_settings;
create trigger subscription_lock_fiscal_settings
before insert or update on public.fiscal_settings
for each row execute function private.enforce_subscription_write_lock();

drop trigger if exists subscription_lock_fiscal_invoices on public.fiscal_invoices;
create trigger subscription_lock_fiscal_invoices
before insert or update on public.fiscal_invoices
for each row execute function private.enforce_subscription_write_lock();

drop trigger if exists subscription_lock_company_users_insert on public.company_users;
create trigger subscription_lock_company_users_insert
before insert on public.company_users
for each row execute function private.enforce_subscription_write_lock();
