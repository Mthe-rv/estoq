-- ESTOQ - Reforco de seguranca das funcoes usadas por RLS.

create schema if not exists private;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function private.user_company_role(target_company_id uuid)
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

create or replace function private.is_company_member(target_company_id uuid)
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

create or replace function private.is_company_owner(target_company_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select private.user_company_role(target_company_id) = 'owner'
$$;

create or replace function private.is_manager_or_owner(target_company_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select private.user_company_role(target_company_id) in ('owner', 'manager')
$$;

drop policy if exists "members can view company" on public.companies;
create policy "members can view company"
on public.companies for select
to authenticated
using (private.is_company_member(id));

drop policy if exists "owners can update company" on public.companies;
create policy "owners can update company"
on public.companies for update
to authenticated
using (private.is_company_owner(id))
with check (private.is_company_owner(id));

drop policy if exists "members can view company users" on public.company_users;
create policy "members can view company users"
on public.company_users for select
to authenticated
using (private.is_company_member(company_id));

drop policy if exists "owners can manage company users" on public.company_users;
create policy "owners can manage company users"
on public.company_users for all
to authenticated
using (private.is_company_owner(company_id))
with check (private.is_company_owner(company_id));

drop policy if exists "members can read products" on public.products;
create policy "members can read products"
on public.products for select
to authenticated
using (private.is_company_member(company_id));

drop policy if exists "managers can manage products" on public.products;
create policy "managers can manage products"
on public.products for all
to authenticated
using (private.is_manager_or_owner(company_id))
with check (private.is_manager_or_owner(company_id));

drop policy if exists "members can manage customers" on public.customers;
create policy "members can manage customers"
on public.customers for all
to authenticated
using (private.is_company_member(company_id))
with check (private.is_company_member(company_id));

drop policy if exists "managers can manage suppliers" on public.suppliers;
create policy "managers can manage suppliers"
on public.suppliers for all
to authenticated
using (private.is_manager_or_owner(company_id))
with check (private.is_manager_or_owner(company_id));

drop policy if exists "members can manage sales" on public.sales;
create policy "members can manage sales"
on public.sales for all
to authenticated
using (private.is_company_member(company_id))
with check (private.is_company_member(company_id));

drop policy if exists "members can manage sale items" on public.sale_items;
create policy "members can manage sale items"
on public.sale_items for all
to authenticated
using (private.is_company_member(company_id))
with check (private.is_company_member(company_id));

drop policy if exists "members can manage stock movements" on public.stock_movements;
create policy "members can manage stock movements"
on public.stock_movements for all
to authenticated
using (private.is_company_member(company_id))
with check (private.is_company_member(company_id));

drop policy if exists "managers can manage cash movements" on public.cash_movements;
create policy "managers can manage cash movements"
on public.cash_movements for all
to authenticated
using (private.is_manager_or_owner(company_id))
with check (private.is_manager_or_owner(company_id));

drop policy if exists "managers can manage receivables" on public.accounts_receivable;
create policy "managers can manage receivables"
on public.accounts_receivable for all
to authenticated
using (private.is_manager_or_owner(company_id))
with check (private.is_manager_or_owner(company_id));

drop policy if exists "managers can manage purchases" on public.purchases;
create policy "managers can manage purchases"
on public.purchases for all
to authenticated
using (private.is_manager_or_owner(company_id))
with check (private.is_manager_or_owner(company_id));

drop policy if exists "managers can manage cash closings" on public.cash_closings;
create policy "managers can manage cash closings"
on public.cash_closings for all
to authenticated
using (private.is_manager_or_owner(company_id))
with check (private.is_manager_or_owner(company_id));

drop policy if exists "owners can view audit logs" on public.audit_logs;
create policy "owners can view audit logs"
on public.audit_logs for select
to authenticated
using (private.is_company_owner(company_id));

drop policy if exists "members can create audit logs" on public.audit_logs;
create policy "members can create audit logs"
on public.audit_logs for insert
to authenticated
with check (private.is_company_member(company_id));

drop function if exists public.user_company_role(uuid);
drop function if exists public.is_company_member(uuid);
drop function if exists public.is_company_owner(uuid);
drop function if exists public.is_manager_or_owner(uuid);

revoke execute on function public.create_company_for_current_user(text, text, text) from public, anon;
grant execute on function public.create_company_for_current_user(text, text, text) to authenticated;

do $$
begin
  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'rls_auto_enable'
      and p.pronargs = 0
  ) then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end;
$$;
