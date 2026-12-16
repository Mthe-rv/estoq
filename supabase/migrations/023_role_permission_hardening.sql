-- ESTOQ - Reforco fino de permissoes por cargo.

create or replace function private.can_sell(target_company_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select private.user_company_role(target_company_id) in ('owner', 'manager', 'cashier', 'seller')
$$;

create or replace function private.can_manage_operations(target_company_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select private.user_company_role(target_company_id) in ('owner', 'manager')
$$;

drop policy if exists "members can manage sales" on public.sales;
drop policy if exists "members can read sales" on public.sales;
drop policy if exists "members can create sales" on public.sales;
drop policy if exists "managers can update sales" on public.sales;
drop policy if exists "managers can delete sales" on public.sales;

create policy "members can read sales"
on public.sales for select
to authenticated
using (private.is_company_member(company_id));

create policy "members can create sales"
on public.sales for insert
to authenticated
with check (private.can_sell(company_id));

create policy "managers can update sales"
on public.sales for update
to authenticated
using (private.can_manage_operations(company_id))
with check (private.can_manage_operations(company_id));

create policy "managers can delete sales"
on public.sales for delete
to authenticated
using (private.can_manage_operations(company_id));

drop policy if exists "members can manage sale items" on public.sale_items;
drop policy if exists "members can read sale items" on public.sale_items;
drop policy if exists "members can create sale items" on public.sale_items;
drop policy if exists "managers can update sale items" on public.sale_items;
drop policy if exists "managers can delete sale items" on public.sale_items;

create policy "members can read sale items"
on public.sale_items for select
to authenticated
using (private.is_company_member(company_id));

create policy "members can create sale items"
on public.sale_items for insert
to authenticated
with check (private.can_sell(company_id));

create policy "managers can update sale items"
on public.sale_items for update
to authenticated
using (private.can_manage_operations(company_id))
with check (private.can_manage_operations(company_id));

create policy "managers can delete sale items"
on public.sale_items for delete
to authenticated
using (private.can_manage_operations(company_id));

drop policy if exists "members can manage stock movements" on public.stock_movements;
drop policy if exists "members can read stock movements" on public.stock_movements;
drop policy if exists "managers can create stock movements" on public.stock_movements;
drop policy if exists "managers can update stock movements" on public.stock_movements;
drop policy if exists "managers can delete stock movements" on public.stock_movements;

create policy "members can read stock movements"
on public.stock_movements for select
to authenticated
using (private.is_company_member(company_id));

create policy "managers can create stock movements"
on public.stock_movements for insert
to authenticated
with check (private.can_manage_operations(company_id));

create policy "managers can update stock movements"
on public.stock_movements for update
to authenticated
using (private.can_manage_operations(company_id))
with check (private.can_manage_operations(company_id));

create policy "managers can delete stock movements"
on public.stock_movements for delete
to authenticated
using (private.can_manage_operations(company_id));
