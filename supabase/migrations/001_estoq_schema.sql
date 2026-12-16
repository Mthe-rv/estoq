-- ESTOQ - Banco de dados inicial para Supabase
-- Rode este arquivo no Supabase em SQL Editor > New query > Run.

create extension if not exists "pgcrypto";

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_name text,
  plan text not null default 'professional' check (plan in ('starter', 'professional', 'premium')),
  subscription_status text not null default 'trial' check (subscription_status in ('trial', 'active', 'past_due', 'canceled')),
  currency text not null default 'BRL',
  pix_key text,
  low_stock_default integer not null default 8,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.company_users (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  email text not null,
  role text not null check (role in ('owner', 'manager', 'cashier')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(company_id, user_id),
  unique(company_id, email)
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  category text,
  sku text,
  unit text not null default 'un',
  price numeric(12,2) not null default 0,
  cost numeric(12,2) not null default 0,
  stock numeric(12,3) not null default 0,
  min_stock numeric(12,3) not null default 0,
  barcode text,
  active boolean not null default true,
  ncm text,
  cfop text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(company_id, barcode)
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  phone text,
  document_type text not null default 'nao_informado' check (document_type in ('cpf', 'cnpj', 'nao_informado')),
  document text,
  city text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  phone text,
  document text,
  contact text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  payment text not null,
  status text not null default 'paid' check (status in ('paid', 'pending', 'refunded', 'canceled')),
  total numeric(12,2) not null default 0,
  canceled_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete cascade,
  product_id uuid not null references public.products(id),
  qty numeric(12,3) not null check (qty > 0),
  price numeric(12,2) not null default 0,
  cost numeric(12,2) not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  product_id uuid not null references public.products(id),
  user_id uuid references auth.users(id) on delete set null,
  type text not null check (type in ('entrada', 'saida', 'transferencia', 'ajuste')),
  qty numeric(12,3) not null check (qty > 0),
  reason text,
  created_at timestamptz not null default now()
);

create table if not exists public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  sale_id uuid references public.sales(id) on delete set null,
  purchase_id uuid,
  user_id uuid references auth.users(id) on delete set null,
  type text not null check (type in ('entrada', 'saida')),
  description text not null,
  amount numeric(12,2) not null check (amount >= 0),
  payment text,
  created_at timestamptz not null default now()
);

create table if not exists public.accounts_receivable (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  sale_id uuid references public.sales(id) on delete set null,
  customer_id uuid references public.customers(id) on delete set null,
  amount numeric(12,2) not null check (amount >= 0),
  due_date date,
  status text not null default 'open' check (status in ('open', 'paid', 'canceled')),
  paid_at timestamptz,
  payment text,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  supplier_id uuid references public.suppliers(id) on delete set null,
  product_id uuid not null references public.products(id),
  user_id uuid references auth.users(id) on delete set null,
  qty numeric(12,3) not null check (qty > 0),
  unit_cost numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  payment text,
  created_at timestamptz not null default now()
);

create table if not exists public.cash_closings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  opening_amount numeric(12,2) not null default 0,
  expected_amount numeric(12,2) not null default 0,
  counted_amount numeric(12,2) not null default 0,
  difference numeric(12,2) not null default 0,
  responsible text,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  action text not null,
  detail text,
  tone text not null default 'info',
  created_at timestamptz not null default now()
);

create index if not exists idx_company_users_user on public.company_users(user_id);
create index if not exists idx_products_company on public.products(company_id);
create index if not exists idx_products_barcode on public.products(company_id, barcode);
create index if not exists idx_customers_company on public.customers(company_id);
create index if not exists idx_sales_company_created on public.sales(company_id, created_at desc);
create index if not exists idx_sale_items_sale on public.sale_items(sale_id);
create index if not exists idx_stock_company_created on public.stock_movements(company_id, created_at desc);
create index if not exists idx_cash_company_created on public.cash_movements(company_id, created_at desc);
create index if not exists idx_receivable_company_status on public.accounts_receivable(company_id, status);
create index if not exists idx_audit_company_created on public.audit_logs(company_id, created_at desc);

drop trigger if exists set_companies_updated_at on public.companies;
create trigger set_companies_updated_at before update on public.companies
for each row execute function public.set_updated_at();

drop trigger if exists set_company_users_updated_at on public.company_users;
create trigger set_company_users_updated_at before update on public.company_users
for each row execute function public.set_updated_at();

drop trigger if exists set_products_updated_at on public.products;
create trigger set_products_updated_at before update on public.products
for each row execute function public.set_updated_at();

drop trigger if exists set_customers_updated_at on public.customers;
create trigger set_customers_updated_at before update on public.customers
for each row execute function public.set_updated_at();

drop trigger if exists set_suppliers_updated_at on public.suppliers;
create trigger set_suppliers_updated_at before update on public.suppliers
for each row execute function public.set_updated_at();

drop trigger if exists set_sales_updated_at on public.sales;
create trigger set_sales_updated_at before update on public.sales
for each row execute function public.set_updated_at();

drop trigger if exists set_receivables_updated_at on public.accounts_receivable;
create trigger set_receivables_updated_at before update on public.accounts_receivable
for each row execute function public.set_updated_at();

create or replace function public.user_company_role(target_company_id uuid)
returns text
language sql
security definer
set search_path = public
stable
as $$
  select role
  from public.company_users
  where user_id = auth.uid()
    and company_id = target_company_id
    and active = true
  limit 1
$$;

create or replace function public.is_company_member(target_company_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.company_users
    where user_id = auth.uid()
      and company_id = target_company_id
      and active = true
  )
$$;

create or replace function public.is_company_owner(target_company_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select public.user_company_role(target_company_id) = 'owner'
$$;

create or replace function public.is_manager_or_owner(target_company_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select public.user_company_role(target_company_id) in ('owner', 'manager')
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
declare
  new_company_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Usuario nao autenticado';
  end if;

  insert into public.companies (name, owner_name, plan, subscription_status)
  values (company_name, owner_name, 'professional', 'trial')
  returning id into new_company_id;

  insert into public.company_users (company_id, user_id, name, email, role, active)
  values (new_company_id, auth.uid(), owner_name, owner_email, 'owner', true);

  return new_company_id;
end;
$$;

alter table public.companies enable row level security;
alter table public.company_users enable row level security;
alter table public.products enable row level security;
alter table public.customers enable row level security;
alter table public.suppliers enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.stock_movements enable row level security;
alter table public.cash_movements enable row level security;
alter table public.accounts_receivable enable row level security;
alter table public.purchases enable row level security;
alter table public.cash_closings enable row level security;
alter table public.audit_logs enable row level security;

drop policy if exists "members can view company" on public.companies;
create policy "members can view company"
on public.companies for select
to authenticated
using (public.is_company_member(id));

drop policy if exists "owners can update company" on public.companies;
create policy "owners can update company"
on public.companies for update
to authenticated
using (public.is_company_owner(id))
with check (public.is_company_owner(id));

drop policy if exists "members can view company users" on public.company_users;
create policy "members can view company users"
on public.company_users for select
to authenticated
using (public.is_company_member(company_id));

drop policy if exists "owners can manage company users" on public.company_users;
create policy "owners can manage company users"
on public.company_users for all
to authenticated
using (public.is_company_owner(company_id))
with check (public.is_company_owner(company_id));

drop policy if exists "members can read products" on public.products;
create policy "members can read products"
on public.products for select
to authenticated
using (public.is_company_member(company_id));

drop policy if exists "managers can manage products" on public.products;
create policy "managers can manage products"
on public.products for all
to authenticated
using (public.is_manager_or_owner(company_id))
with check (public.is_manager_or_owner(company_id));

drop policy if exists "members can manage customers" on public.customers;
create policy "members can manage customers"
on public.customers for all
to authenticated
using (public.is_company_member(company_id))
with check (public.is_company_member(company_id));

drop policy if exists "managers can manage suppliers" on public.suppliers;
create policy "managers can manage suppliers"
on public.suppliers for all
to authenticated
using (public.is_manager_or_owner(company_id))
with check (public.is_manager_or_owner(company_id));

drop policy if exists "members can manage sales" on public.sales;
create policy "members can manage sales"
on public.sales for all
to authenticated
using (public.is_company_member(company_id))
with check (public.is_company_member(company_id));

drop policy if exists "members can manage sale items" on public.sale_items;
create policy "members can manage sale items"
on public.sale_items for all
to authenticated
using (public.is_company_member(company_id))
with check (public.is_company_member(company_id));

drop policy if exists "members can manage stock movements" on public.stock_movements;
create policy "members can manage stock movements"
on public.stock_movements for all
to authenticated
using (public.is_company_member(company_id))
with check (public.is_company_member(company_id));

drop policy if exists "managers can manage cash movements" on public.cash_movements;
create policy "managers can manage cash movements"
on public.cash_movements for all
to authenticated
using (public.is_manager_or_owner(company_id))
with check (public.is_manager_or_owner(company_id));

drop policy if exists "managers can manage receivables" on public.accounts_receivable;
create policy "managers can manage receivables"
on public.accounts_receivable for all
to authenticated
using (public.is_manager_or_owner(company_id))
with check (public.is_manager_or_owner(company_id));

drop policy if exists "managers can manage purchases" on public.purchases;
create policy "managers can manage purchases"
on public.purchases for all
to authenticated
using (public.is_manager_or_owner(company_id))
with check (public.is_manager_or_owner(company_id));

drop policy if exists "managers can manage cash closings" on public.cash_closings;
create policy "managers can manage cash closings"
on public.cash_closings for all
to authenticated
using (public.is_manager_or_owner(company_id))
with check (public.is_manager_or_owner(company_id));

drop policy if exists "owners can view audit logs" on public.audit_logs;
create policy "owners can view audit logs"
on public.audit_logs for select
to authenticated
using (public.is_company_owner(company_id));

drop policy if exists "members can create audit logs" on public.audit_logs;
create policy "members can create audit logs"
on public.audit_logs for insert
to authenticated
with check (public.is_company_member(company_id));

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on function public.create_company_for_current_user(text, text, text) to authenticated;
grant execute on function public.user_company_role(uuid) to authenticated;
grant execute on function public.is_company_member(uuid) to authenticated;
grant execute on function public.is_company_owner(uuid) to authenticated;
grant execute on function public.is_manager_or_owner(uuid) to authenticated;

alter default privileges in schema public
grant select, insert, update, delete on tables to authenticated;
