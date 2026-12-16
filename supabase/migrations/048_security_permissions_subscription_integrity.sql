-- ESTOQ - Hardening de permissoes, assinatura e integridade multiempresa.
-- Escopo: regras no banco, sem depender apenas da interface.

create or replace function private.user_company_role(target_company_id uuid)
returns text
language sql
security definer
set search_path = public
stable
as $$
  select role
  from public.company_users
  where company_id = target_company_id
    and user_id = auth.uid()
    and active = true
  order by created_at desc, id desc
  limit 1
$$;

create or replace function private.is_company_member(target_company_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select private.user_company_role(target_company_id) in ('owner', 'manager', 'cashier', 'seller')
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

create or replace function private.can_sell(target_company_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select private.user_company_role(target_company_id) in ('owner', 'manager', 'cashier', 'seller')
$$;

create or replace function private.can_manage_cash(target_company_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select private.user_company_role(target_company_id) in ('owner', 'manager', 'cashier')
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

create or replace function private.can_manage_customers(target_company_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select private.user_company_role(target_company_id) in ('owner', 'manager', 'cashier', 'seller')
$$;

create or replace function private.can_read_finance(target_company_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select private.user_company_role(target_company_id) in ('owner', 'manager', 'cashier')
$$;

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
    when subscription_status = 'active'
      then coalesce(plan, 'professional')
    else 'starter'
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

-- Policies por cargo.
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
drop policy if exists "owners can manage company users" on public.company_users;
create policy "team can view permitted members"
on public.company_users for select
to authenticated
using (
  private.is_company_owner(company_id)
  or private.is_manager_or_owner(company_id)
  or user_id = auth.uid()
);

create policy "owners can create company users"
on public.company_users for insert
to authenticated
with check (private.is_company_owner(company_id));

create policy "owners can update company users"
on public.company_users for update
to authenticated
using (private.is_company_owner(company_id))
with check (private.is_company_owner(company_id));

create policy "owners can delete company users"
on public.company_users for delete
to authenticated
using (private.is_company_owner(company_id));

drop policy if exists "members can read products" on public.products;
drop policy if exists "managers can manage products" on public.products;
create policy "team can read products"
on public.products for select
to authenticated
using (private.can_sell(company_id));

create policy "operators can create products"
on public.products for insert
to authenticated
with check (private.can_manage_operations(company_id));

create policy "operators can update products"
on public.products for update
to authenticated
using (private.can_manage_operations(company_id))
with check (private.can_manage_operations(company_id));

create policy "operators can delete products"
on public.products for delete
to authenticated
using (private.can_manage_operations(company_id));

drop policy if exists "members can manage customers" on public.customers;
create policy "team can read customers"
on public.customers for select
to authenticated
using (private.can_manage_customers(company_id));

create policy "team can create customers"
on public.customers for insert
to authenticated
with check (private.can_manage_customers(company_id));

create policy "team can update customers"
on public.customers for update
to authenticated
using (private.can_manage_customers(company_id))
with check (private.can_manage_customers(company_id));

create policy "managers can delete customers"
on public.customers for delete
to authenticated
using (private.can_manage_operations(company_id));

drop policy if exists "managers can manage suppliers" on public.suppliers;
create policy "managers can read suppliers"
on public.suppliers for select
to authenticated
using (private.can_manage_operations(company_id));

create policy "managers can create suppliers"
on public.suppliers for insert
to authenticated
with check (private.can_manage_operations(company_id));

create policy "managers can update suppliers"
on public.suppliers for update
to authenticated
using (private.can_manage_operations(company_id))
with check (private.can_manage_operations(company_id));

create policy "managers can delete suppliers"
on public.suppliers for delete
to authenticated
using (private.can_manage_operations(company_id));

drop policy if exists "members can read sales" on public.sales;
drop policy if exists "members can create sales" on public.sales;
drop policy if exists "managers can update sales" on public.sales;
drop policy if exists "managers can delete sales" on public.sales;
create policy "team can read sales"
on public.sales for select
to authenticated
using (
  private.can_read_finance(company_id)
  or seller_id in (
    select id from public.company_users
    where company_id = sales.company_id
      and user_id = auth.uid()
      and active = true
  )
  or user_id = auth.uid()
);

create policy "team can create sales"
on public.sales for insert
to authenticated
with check (
  private.can_sell(company_id)
  and (
    private.can_read_finance(company_id)
    or seller_id is null
    or seller_id in (
      select id
      from public.company_users
      where company_id = sales.company_id
        and user_id = auth.uid()
        and active = true
    )
  )
);

create policy "managers can update sales"
on public.sales for update
to authenticated
using (private.can_manage_operations(company_id))
with check (private.can_manage_operations(company_id));

create policy "managers can delete sales"
on public.sales for delete
to authenticated
using (private.can_manage_operations(company_id));

drop policy if exists "members can read sale items" on public.sale_items;
drop policy if exists "members can create sale items" on public.sale_items;
drop policy if exists "managers can update sale items" on public.sale_items;
drop policy if exists "managers can delete sale items" on public.sale_items;
create policy "team can read sale items"
on public.sale_items for select
to authenticated
using (
  private.can_read_finance(company_id)
  or exists (
    select 1
    from public.sales s
    where s.id = sale_items.sale_id
      and s.company_id = sale_items.company_id
      and (
        s.user_id = auth.uid()
        or s.seller_id in (
          select cu.id
          from public.company_users cu
          where cu.company_id = sale_items.company_id
            and cu.user_id = auth.uid()
            and cu.active = true
        )
      )
  )
);

create policy "team can create sale items"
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

drop policy if exists "members can read stock movements" on public.stock_movements;
drop policy if exists "managers can create stock movements" on public.stock_movements;
drop policy if exists "managers can update stock movements" on public.stock_movements;
drop policy if exists "managers can delete stock movements" on public.stock_movements;
create policy "managers can read stock movements"
on public.stock_movements for select
to authenticated
using (private.can_manage_operations(company_id));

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

drop policy if exists "cash operators can manage cash movements" on public.cash_movements;
create policy "cash operators can read cash movements"
on public.cash_movements for select
to authenticated
using (private.can_read_finance(company_id));

create policy "cash operators can create cash movements"
on public.cash_movements for insert
to authenticated
with check (private.can_manage_cash(company_id));

create policy "cash operators can update cash movements"
on public.cash_movements for update
to authenticated
using (private.can_manage_cash(company_id))
with check (private.can_manage_cash(company_id));

create policy "managers can delete cash movements"
on public.cash_movements for delete
to authenticated
using (private.can_manage_operations(company_id));

drop policy if exists "cash operators can manage cash closings" on public.cash_closings;
create policy "cash operators can read cash closings"
on public.cash_closings for select
to authenticated
using (private.can_read_finance(company_id));

create policy "cash operators can create cash closings"
on public.cash_closings for insert
to authenticated
with check (private.can_manage_cash(company_id));

create policy "cash operators can update cash closings"
on public.cash_closings for update
to authenticated
using (private.can_manage_cash(company_id))
with check (private.can_manage_cash(company_id));

drop policy if exists "cash operators can manage receivables" on public.accounts_receivable;
create policy "cash operators can read receivables"
on public.accounts_receivable for select
to authenticated
using (private.can_read_finance(company_id));

create policy "cash operators can create receivables"
on public.accounts_receivable for insert
to authenticated
with check (private.can_manage_cash(company_id));

create policy "cash operators can update receivables"
on public.accounts_receivable for update
to authenticated
using (private.can_manage_cash(company_id))
with check (private.can_manage_cash(company_id));

drop policy if exists "product_batches_select_company" on public.product_batches;
drop policy if exists "product_batches_manage_company" on public.product_batches;
create policy "managers can read product batches"
on public.product_batches for select
to authenticated
using (private.can_manage_operations(company_id));

create policy "managers can create product batches"
on public.product_batches for insert
to authenticated
with check (private.can_manage_operations(company_id));

create policy "managers can update product batches"
on public.product_batches for update
to authenticated
using (private.can_manage_operations(company_id))
with check (private.can_manage_operations(company_id));

create policy "managers can delete product batches"
on public.product_batches for delete
to authenticated
using (private.can_manage_operations(company_id));

drop policy if exists "members can create plan feedback" on public.plan_feedback;
create policy "members can create plan feedback"
on public.plan_feedback for insert
to authenticated
with check (private.is_company_member(company_id) and user_id = (select auth.uid()));

drop policy if exists "owners can view plan feedback" on public.plan_feedback;
create policy "owners can view plan feedback"
on public.plan_feedback for select
to authenticated
using (private.is_company_owner(company_id));

-- Travas de escrita por status de assinatura.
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

drop trigger if exists subscription_lock_sales on public.sales;
create trigger subscription_lock_sales
before insert or update or delete on public.sales
for each row execute function private.enforce_subscription_write_lock();

drop trigger if exists subscription_lock_sale_items on public.sale_items;
create trigger subscription_lock_sale_items
before insert or update or delete on public.sale_items
for each row execute function private.enforce_subscription_write_lock();

drop trigger if exists subscription_lock_stock_movements on public.stock_movements;
create trigger subscription_lock_stock_movements
before insert or update or delete on public.stock_movements
for each row execute function private.enforce_subscription_write_lock();

drop trigger if exists subscription_lock_cash_movements on public.cash_movements;
create trigger subscription_lock_cash_movements
before insert or update or delete on public.cash_movements
for each row execute function private.enforce_subscription_write_lock();

drop trigger if exists subscription_lock_receivables on public.accounts_receivable;
create trigger subscription_lock_receivables
before insert or update or delete on public.accounts_receivable
for each row execute function private.enforce_subscription_write_lock();

drop trigger if exists subscription_lock_cash_closings on public.cash_closings;
create trigger subscription_lock_cash_closings
before insert or update or delete on public.cash_closings
for each row execute function private.enforce_subscription_write_lock();

drop trigger if exists subscription_lock_company_users_insert on public.company_users;
create trigger subscription_lock_company_users_insert
before insert on public.company_users
for each row execute function private.enforce_subscription_write_lock();

drop trigger if exists subscription_lock_company_users_update on public.company_users;
create trigger subscription_lock_company_users_update
before update or delete on public.company_users
for each row execute function private.enforce_subscription_write_lock();

-- Integridade multiempresa: valida referencias cruzadas com company_id.
create or replace function private.enforce_company_relationships()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if tg_table_name = 'sales' then
    if new.customer_id is not null and not exists (
      select 1 from public.customers c where c.id = new.customer_id and c.company_id = new.company_id
    ) then
      raise exception 'Cliente nao pertence a empresa da venda.';
    end if;

    if new.seller_id is not null and not exists (
      select 1 from public.company_users cu where cu.id = new.seller_id and cu.company_id = new.company_id
    ) then
      raise exception 'Vendedor nao pertence a empresa da venda.';
    end if;
  end if;

  if tg_table_name = 'sale_items' then
    if not exists (
      select 1 from public.sales s where s.id = new.sale_id and s.company_id = new.company_id
    ) then
      raise exception 'Venda nao pertence a empresa do item.';
    end if;

    if not exists (
      select 1 from public.products p where p.id = new.product_id and p.company_id = new.company_id
    ) then
      raise exception 'Produto nao pertence a empresa do item.';
    end if;
  end if;

  if tg_table_name = 'stock_movements' then
    if not exists (
      select 1 from public.products p where p.id = new.product_id and p.company_id = new.company_id
    ) then
      raise exception 'Produto nao pertence a empresa da movimentacao.';
    end if;
  end if;

  if tg_table_name = 'products' then
    if new.supplier_id is not null and not exists (
      select 1 from public.suppliers s where s.id = new.supplier_id and s.company_id = new.company_id
    ) then
      raise exception 'Fornecedor nao pertence a empresa do produto.';
    end if;
  end if;

  if tg_table_name = 'accounts_receivable' then
    if new.sale_id is not null and not exists (
      select 1 from public.sales s where s.id = new.sale_id and s.company_id = new.company_id
    ) then
      raise exception 'Venda nao pertence a empresa da conta a receber.';
    end if;

    if new.customer_id is not null and not exists (
      select 1 from public.customers c where c.id = new.customer_id and c.company_id = new.company_id
    ) then
      raise exception 'Cliente nao pertence a empresa da conta a receber.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_company_relationships_sales on public.sales;
create trigger enforce_company_relationships_sales
before insert or update on public.sales
for each row execute function private.enforce_company_relationships();

drop trigger if exists enforce_company_relationships_sale_items on public.sale_items;
create trigger enforce_company_relationships_sale_items
before insert or update on public.sale_items
for each row execute function private.enforce_company_relationships();

drop trigger if exists enforce_company_relationships_stock_movements on public.stock_movements;
create trigger enforce_company_relationships_stock_movements
before insert or update on public.stock_movements
for each row execute function private.enforce_company_relationships();

drop trigger if exists enforce_company_relationships_products on public.products;
create trigger enforce_company_relationships_products
before insert or update on public.products
for each row execute function private.enforce_company_relationships();

drop trigger if exists enforce_company_relationships_receivables on public.accounts_receivable;
create trigger enforce_company_relationships_receivables
before insert or update on public.accounts_receivable
for each row execute function private.enforce_company_relationships();

-- Menor superficie para funcoes legadas nao usadas pelo app atual.
revoke all on function public.add_company_employee(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.register_sale(uuid, uuid, uuid, numeric, text, date, uuid, numeric) from public, anon, authenticated;

-- Grants explicitos das RPCs usadas pelo app.
grant execute on function public.claim_pending_company_membership() to authenticated;
grant execute on function public.claim_pending_paid_subscription(text, text, text) to authenticated;
grant execute on function public.create_company_for_current_user(text, text, text) to authenticated;
grant execute on function public.create_company_for_current_user(text, text, text, text) to authenticated;
grant execute on function public.create_company_for_current_user(text, text, text, text, text, text) to authenticated;
grant execute on function public.create_company_for_owner(text, text) to authenticated;
grant execute on function public.get_reports_snapshot(uuid, text) to authenticated;
grant execute on function public.register_sale_cart(uuid, jsonb, uuid, text, date, uuid, numeric) to authenticated;
grant execute on function public.register_stock_movement(uuid, uuid, text, numeric, text) to authenticated;
grant execute on function public.receive_account_receivable(uuid, text) to authenticated;
grant execute on function public.reverse_sale(uuid, text, text) to authenticated;
grant execute on function public.register_purchase(uuid, uuid, uuid, numeric, numeric, text) to authenticated;
grant execute on function public.create_fiscal_invoice_from_sale(uuid, text, text) to authenticated;
grant execute on function public.update_fiscal_invoice_status(uuid, text, text, text, text, text) to authenticated;
grant execute on function public.update_company_employee_role(uuid, text) to authenticated;
grant execute on function public.set_company_employee_active(uuid, boolean) to authenticated;
grant execute on function public.remove_company_employee(uuid) to authenticated;
