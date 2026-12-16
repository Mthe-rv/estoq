alter table public.cash_movements
  drop constraint if exists cash_movements_purchase_id_fkey;

alter table public.cash_movements
  add constraint cash_movements_purchase_id_fkey
  foreign key (purchase_id)
  references public.purchases(id)
  on delete set null;

create or replace function public.register_purchase(
  p_company_id uuid,
  p_supplier_id uuid,
  p_product_id uuid,
  p_qty numeric,
  p_unit_cost numeric,
  p_payment text
)
returns table (
  purchase_id uuid,
  purchase_total numeric,
  new_stock numeric
)
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_user_id uuid := auth.uid();
  v_product public.products%rowtype;
  v_purchase_id uuid;
  v_total numeric(12,2);
  v_stock numeric(12,3);
begin
  if v_user_id is null then
    raise exception 'Usuario nao autenticado.';
  end if;

  if not private.is_manager_or_owner(p_company_id) then
    raise exception 'Sem permissao para registrar compras.';
  end if;

  if p_qty <= 0 then
    raise exception 'Quantidade precisa ser maior que zero.';
  end if;

  if p_unit_cost < 0 then
    raise exception 'Custo nao pode ser negativo.';
  end if;

  if p_supplier_id is not null and not exists (
    select 1 from public.suppliers where id = p_supplier_id and company_id = p_company_id
  ) then
    raise exception 'Fornecedor invalido para esta empresa.';
  end if;

  select *
  into v_product
  from public.products
  where id = p_product_id
    and company_id = p_company_id
  for update;

  if not found then
    raise exception 'Produto nao encontrado.';
  end if;

  v_total := round((p_qty * p_unit_cost)::numeric, 2);
  v_stock := v_product.stock + p_qty;

  insert into public.purchases (
    company_id,
    supplier_id,
    product_id,
    user_id,
    qty,
    unit_cost,
    total,
    payment
  )
  values (
    p_company_id,
    p_supplier_id,
    p_product_id,
    v_user_id,
    p_qty,
    p_unit_cost,
    v_total,
    p_payment
  )
  returning id into v_purchase_id;

  update public.products
  set
    stock = v_stock,
    cost = p_unit_cost,
    updated_at = now()
  where id = p_product_id;

  insert into public.stock_movements (
    company_id,
    product_id,
    user_id,
    type,
    qty,
    reason
  )
  values (
    p_company_id,
    p_product_id,
    v_user_id,
    'entrada',
    p_qty,
    'Compra fornecedor ' || v_purchase_id
  );

  insert into public.cash_movements (
    company_id,
    purchase_id,
    user_id,
    type,
    description,
    amount,
    payment
  )
  values (
    p_company_id,
    v_purchase_id,
    v_user_id,
    'saida',
    'Compra fornecedor - ' || v_product.name,
    v_total,
    p_payment
  );

  return query
  select v_purchase_id, v_total, v_stock;
end;
$$;

revoke all on function public.register_purchase(uuid, uuid, uuid, numeric, numeric, text) from public;
revoke all on function public.register_purchase(uuid, uuid, uuid, numeric, numeric, text) from anon;
grant execute on function public.register_purchase(uuid, uuid, uuid, numeric, numeric, text) to authenticated;
