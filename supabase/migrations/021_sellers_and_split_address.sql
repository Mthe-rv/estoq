alter table public.customers
  add column if not exists street text,
  add column if not exists number text,
  add column if not exists district text,
  add column if not exists complement text;

alter table public.suppliers
  add column if not exists street text,
  add column if not exists number text,
  add column if not exists district text,
  add column if not exists complement text;

alter table public.company_users
  add column if not exists commission_rate numeric(5,2) not null default 0;

alter table public.company_users
  drop constraint if exists company_users_role_check;

alter table public.company_users
  add constraint company_users_role_check
  check (role in ('owner', 'manager', 'cashier', 'seller'));

alter table public.sales
  add column if not exists seller_id uuid references public.company_users(id) on delete set null,
  add column if not exists seller_commission_rate numeric(5,2) not null default 0,
  add column if not exists seller_commission_amount numeric(12,2) not null default 0;

create index if not exists sales_company_seller_idx on public.sales(company_id, seller_id);

create or replace function private.is_seller_or_member(target_company_id uuid, target_seller_id uuid)
returns boolean
language sql
security definer
set search_path = public, private
as $$
  select target_seller_id is null
    or exists (
      select 1
      from public.company_users
      where id = target_seller_id
        and company_id = target_company_id
        and active = true
        and role in ('seller', 'cashier', 'manager', 'owner')
    )
$$;
