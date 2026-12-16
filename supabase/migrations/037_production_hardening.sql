alter table public.companies
  add column if not exists trial_ends_at timestamptz;

update public.companies
set trial_ends_at = coalesce(trial_ends_at, stripe_current_period_end, created_at + interval '15 days')
where subscription_status = 'trial';

alter table public.companies
  alter column cancellation_password drop not null,
  alter column cancellation_password drop default;

update public.companies
set cancellation_password = null
where cancellation_password is not null;

create or replace function private.strip_deprecated_cancellation_password()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  new.cancellation_password := null;
  return new;
end;
$$;

drop trigger if exists strip_deprecated_cancellation_password on public.companies;
create trigger strip_deprecated_cancellation_password
before insert or update on public.companies
for each row execute function private.strip_deprecated_cancellation_password();

create or replace function private.effective_company_plan(target_company_id uuid)
returns text
language sql
security definer
set search_path = public, private
stable
as $$
  select case
    when subscription_status = 'trial'
      and coalesce(trial_ends_at, created_at + interval '15 days') > now()
      then 'premium'
    else coalesce(plan, 'professional')
  end
  from public.companies
  where id = target_company_id
$$;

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
      and (
        subscription_status = 'active'
        or (
          subscription_status = 'trial'
          and coalesce(trial_ends_at, created_at + interval '15 days') > now()
        )
      )
  )
$$;

create or replace function public.create_company_for_current_user(
  company_name text,
  owner_name text,
  owner_email text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.create_company_for_current_user(company_name, owner_name, owner_email, 'professional');
end;
$$;

create or replace function public.create_company_for_current_user(
  company_name text,
  owner_name text,
  owner_email text,
  selected_plan text default 'professional'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_company_name text := nullif(trim(company_name), '');
  v_owner_name text := coalesce(nullif(trim(owner_name), ''), nullif(trim(owner_email), ''), 'Proprietario');
  v_owner_email text := lower(coalesce(nullif(trim(owner_email), ''), auth.jwt() ->> 'email', ''));
  v_selected_plan text := case
    when selected_plan in ('starter', 'professional', 'premium') then selected_plan
    else 'professional'
  end;
  existing_company_id uuid;
  new_company_id uuid;
begin
  if v_user_id is null then
    raise exception 'Usuario nao autenticado.';
  end if;

  if v_company_name is null then
    raise exception 'Informe o nome da empresa.';
  end if;

  perform pg_advisory_xact_lock(hashtext(v_user_id::text));

  select company_id
    into existing_company_id
  from public.company_users
  where user_id = v_user_id
    and active = true
  order by created_at desc, id desc
  limit 1;

  if existing_company_id is not null then
    return existing_company_id;
  end if;

  insert into public.companies (name, owner_name, plan, subscription_status, trial_ends_at)
  values (v_company_name, v_owner_name, v_selected_plan, 'trial', now() + interval '15 days')
  returning id into new_company_id;

  insert into public.company_users (company_id, user_id, name, email, role, active)
  values (new_company_id, v_user_id, v_owner_name, v_owner_email, 'owner', true);

  return new_company_id;
end;
$$;

revoke execute on function public.create_company_for_current_user(text, text, text) from public, anon;
grant execute on function public.create_company_for_current_user(text, text, text) to authenticated;
revoke execute on function public.create_company_for_current_user(text, text, text, text) from public, anon;
grant execute on function public.create_company_for_current_user(text, text, text, text) to authenticated;

create index if not exists idx_companies_subscription_trial on public.companies (subscription_status, trial_ends_at);
create index if not exists idx_accounts_receivable_customer_id on public.accounts_receivable (customer_id);
create index if not exists idx_accounts_receivable_sale_id on public.accounts_receivable (sale_id);
create index if not exists idx_audit_logs_user_id on public.audit_logs (user_id);
create index if not exists idx_cash_closings_company_id on public.cash_closings (company_id);
create index if not exists idx_cash_closings_user_id on public.cash_closings (user_id);
create index if not exists idx_cash_movements_purchase_id on public.cash_movements (purchase_id);
create index if not exists idx_cash_movements_sale_id on public.cash_movements (sale_id);
create index if not exists idx_cash_movements_user_id on public.cash_movements (user_id);
create index if not exists idx_fiscal_invoices_created_by on public.fiscal_invoices (created_by);
create index if not exists idx_fiscal_invoices_customer_id on public.fiscal_invoices (customer_id);
create index if not exists idx_fiscal_invoices_sale_id on public.fiscal_invoices (sale_id);
create index if not exists idx_plan_feedback_user_id on public.plan_feedback (user_id);
create index if not exists idx_products_supplier_id on public.products (supplier_id);
create index if not exists idx_purchases_company_id on public.purchases (company_id);
create index if not exists idx_purchases_product_id on public.purchases (product_id);
create index if not exists idx_purchases_supplier_id on public.purchases (supplier_id);
create index if not exists idx_purchases_user_id on public.purchases (user_id);
create index if not exists idx_sale_items_company_id on public.sale_items (company_id);
create index if not exists idx_sale_items_product_id on public.sale_items (product_id);
create index if not exists idx_sales_customer_id on public.sales (customer_id);
create index if not exists idx_sales_seller_id on public.sales (seller_id);
create index if not exists idx_sales_user_id on public.sales (user_id);
create index if not exists idx_stock_movements_product_id on public.stock_movements (product_id);
create index if not exists idx_stock_movements_user_id on public.stock_movements (user_id);
create index if not exists idx_suppliers_company_id on public.suppliers (company_id);

create table if not exists public.product_batches (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  batch_code text,
  quantity numeric(12, 2) not null default 0,
  expires_at date,
  discount_percent numeric(5, 2) not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (quantity >= 0),
  check (discount_percent >= 0 and discount_percent <= 100)
);

alter table public.product_batches enable row level security;

create index if not exists idx_product_batches_company_product on public.product_batches (company_id, product_id);
create index if not exists idx_product_batches_expires_at on public.product_batches (company_id, expires_at);

drop policy if exists "product_batches_select_company" on public.product_batches;
create policy "product_batches_select_company" on public.product_batches
for select
using (private.is_company_member(company_id));

drop policy if exists "product_batches_manage_company" on public.product_batches;
create policy "product_batches_manage_company" on public.product_batches
for all
using (private.is_manager_or_owner(company_id))
with check (private.is_manager_or_owner(company_id));

grant select, insert, update, delete on public.product_batches to authenticated;
