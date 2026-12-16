-- Permite que funcionarios ativos consultem o catalogo da propria empresa.
-- Alterar produtos continua restrito a dono/gerente pelas policies de insert/update/delete.

create or replace function private.can_read_company_catalog(target_company_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select private.user_company_role(target_company_id) in ('owner', 'manager', 'cashier', 'seller_cashier', 'seller')
$$;

drop policy if exists "team can read products" on public.products;

create policy "team can read products"
on public.products for select
to authenticated
using (private.can_read_company_catalog(company_id));
