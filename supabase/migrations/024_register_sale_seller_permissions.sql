-- ESTOQ - Venda grava vendedor e comissao dentro da transacao.

drop function if exists public.register_sale(uuid, uuid, uuid, numeric, text, date);

create or replace function public.register_sale(
  p_company_id uuid,
  p_product_id uuid,
  p_customer_id uuid,
  p_qty numeric,
  p_payment text,
  p_due_date date default null,
  p_seller_id uuid default null,
  p_seller_commission_rate numeric default 0
)
returns table (
  sale_id uuid,
  sale_created_at timestamptz,
  sale_total numeric,
  sale_status text,
  new_stock numeric
)
language plpgsql
security definer
set search_path = public, private
as $$
declare
  current_stock numeric;
  product_price numeric;
  product_cost numeric;
  product_name text;
  computed_total numeric;
  computed_status text;
  computed_commission_rate numeric := 0;
  computed_commission_amount numeric := 0;
  created_sale_id uuid;
  created_at_value timestamptz;
  actor_member public.company_users%rowtype;
  seller_member public.company_users%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Usuario nao autenticado';
  end if;

  select *
    into actor_member
  from public.company_users
  where user_id = auth.uid()
    and company_id = p_company_id
    and active = true
  limit 1;

  if actor_member.id is null then
    raise exception 'Sem permissao para vender nesta empresa';
  end if;

  if actor_member.role not in ('owner', 'manager', 'cashier', 'seller') then
    raise exception 'Seu cargo nao permite registrar vendas';
  end if;

  if p_seller_id is null then
    seller_member := actor_member;
  else
    select *
      into seller_member
    from public.company_users
    where id = p_seller_id
      and company_id = p_company_id
      and active = true;

    if seller_member.id is null then
      raise exception 'Vendedor nao encontrado nesta empresa';
    end if;

    if actor_member.role not in ('owner', 'manager') and seller_member.id <> actor_member.id then
      raise exception 'Seu cargo nao permite selecionar outro vendedor';
    end if;
  end if;

  if p_qty is null or p_qty <= 0 then
    raise exception 'Quantidade deve ser maior que zero';
  end if;

  select stock, price, cost, name
    into current_stock, product_price, product_cost, product_name
  from public.products
  where id = p_product_id
    and company_id = p_company_id
    and active = true
  for update;

  if current_stock is null then
    raise exception 'Produto nao encontrado ou inativo';
  end if;

  if p_qty > current_stock then
    raise exception 'Estoque insuficiente para esta venda';
  end if;

  if p_payment = 'Fiado' and p_customer_id is null then
    raise exception 'Venda fiado precisa de cliente cadastrado';
  end if;

  if p_customer_id is not null and not exists (
    select 1 from public.customers where id = p_customer_id and company_id = p_company_id
  ) then
    raise exception 'Cliente nao encontrado nesta empresa';
  end if;

  computed_total := p_qty * product_price;
  computed_status := case when p_payment = 'Fiado' then 'pending' else 'paid' end;

  if seller_member.role = 'seller' then
    computed_commission_rate := coalesce(seller_member.commission_rate, p_seller_commission_rate, 0);
    computed_commission_amount := round((computed_total * computed_commission_rate) / 100, 2);
  end if;

  insert into public.sales (
    company_id,
    customer_id,
    user_id,
    payment,
    status,
    total,
    seller_id,
    seller_commission_rate,
    seller_commission_amount
  )
  values (
    p_company_id,
    p_customer_id,
    auth.uid(),
    p_payment,
    computed_status,
    computed_total,
    seller_member.id,
    computed_commission_rate,
    computed_commission_amount
  )
  returning id, created_at into created_sale_id, created_at_value;

  insert into public.sale_items (company_id, sale_id, product_id, qty, price, cost)
  values (p_company_id, created_sale_id, p_product_id, p_qty, product_price, product_cost);

  update public.products
    set stock = current_stock - p_qty,
        updated_at = now()
  where id = p_product_id
    and company_id = p_company_id;

  insert into public.stock_movements (company_id, product_id, user_id, type, qty, reason)
  values (p_company_id, p_product_id, auth.uid(), 'saida', p_qty, 'Venda ' || created_sale_id::text);

  if p_payment = 'Fiado' then
    insert into public.accounts_receivable (company_id, sale_id, customer_id, amount, due_date, status, description)
    values (p_company_id, created_sale_id, p_customer_id, computed_total, p_due_date, 'open', 'Venda fiado - ' || product_name);
  else
    insert into public.cash_movements (company_id, sale_id, user_id, type, description, amount, payment)
    values (p_company_id, created_sale_id, auth.uid(), 'entrada', 'Venda realizada - ' || product_name, computed_total, p_payment);
  end if;

  return query
  select created_sale_id, created_at_value, computed_total, computed_status, current_stock - p_qty;
end;
$$;

revoke all on function public.register_sale(uuid, uuid, uuid, numeric, text, date, uuid, numeric) from public;
revoke all on function public.register_sale(uuid, uuid, uuid, numeric, text, date, uuid, numeric) from anon;
grant execute on function public.register_sale(uuid, uuid, uuid, numeric, text, date, uuid, numeric) to authenticated;
