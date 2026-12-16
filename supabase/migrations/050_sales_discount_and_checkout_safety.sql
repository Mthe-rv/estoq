alter table public.sales
  add column if not exists discount_amount numeric(12,2) not null default 0;

create or replace function public.register_sale_cart(
  p_company_id uuid,
  p_items jsonb,
  p_customer_id uuid,
  p_payment text,
  p_due_date date default null,
  p_seller_id uuid default null,
  p_seller_commission_rate numeric default 0,
  p_discount_amount numeric default 0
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
  item_row record;
  current_stock numeric;
  product_price numeric;
  product_cost numeric;
  product_name text;
  product_discount numeric;
  computed_subtotal numeric := 0;
  computed_discount numeric := 0;
  computed_total numeric := 0;
  computed_status text;
  computed_commission_rate numeric := 0;
  computed_commission_amount numeric := 0;
  created_sale_id uuid;
  created_at_value timestamptz;
  first_product_name text := '';
  item_count int := 0;
  actor_member public.company_users%rowtype;
  seller_member public.company_users%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Usuario nao autenticado';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Adicione pelo menos um produto na venda';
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

  if actor_member.role not in ('owner', 'manager', 'cashier', 'seller_cashier') then
    raise exception 'Seu cargo nao permite finalizar vendas';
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

  if p_payment = 'Fiado' and p_customer_id is null then
    raise exception 'Venda fiado precisa de cliente cadastrado';
  end if;

  if p_customer_id is not null and not exists (
    select 1 from public.customers where id = p_customer_id and company_id = p_company_id
  ) then
    raise exception 'Cliente nao encontrado nesta empresa';
  end if;

  computed_status := case when p_payment = 'Fiado' then 'pending' else 'paid' end;

  insert into public.sales (
    company_id,
    customer_id,
    user_id,
    payment,
    status,
    total,
    discount_amount,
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
    0,
    0,
    seller_member.id,
    0,
    0
  )
  returning id, created_at into created_sale_id, created_at_value;

  for item_row in
    select product_id, sum(qty) as qty
    from jsonb_to_recordset(p_items) as item(product_id uuid, qty numeric)
    group by product_id
  loop
    if item_row.product_id is null or item_row.qty is null or item_row.qty <= 0 then
      raise exception 'Quantidade deve ser maior que zero';
    end if;

    select
      stock,
      round(price * (1 - (least(greatest(coalesce(expiry_discount_percent, 0), 0), 100) / 100)), 2),
      cost,
      name,
      coalesce(expiry_discount_percent, 0)
      into current_stock, product_price, product_cost, product_name, product_discount
    from public.products
    where id = item_row.product_id
      and company_id = p_company_id
      and active = true
    for update;

    if current_stock is null then
      raise exception 'Produto nao encontrado ou inativo';
    end if;

    if item_row.qty > current_stock then
      raise exception 'Estoque insuficiente para %', product_name;
    end if;

    item_count := item_count + 1;
    if first_product_name = '' then
      first_product_name := product_name;
    end if;

    computed_subtotal := computed_subtotal + (item_row.qty * product_price);

    insert into public.sale_items (company_id, sale_id, product_id, qty, price, cost)
    values (p_company_id, created_sale_id, item_row.product_id, item_row.qty, product_price, product_cost);

    update public.products
      set stock = current_stock - item_row.qty,
          updated_at = now()
    where id = item_row.product_id
      and company_id = p_company_id;

    insert into public.stock_movements (company_id, product_id, user_id, type, qty, reason)
    values (p_company_id, item_row.product_id, auth.uid(), 'saida', item_row.qty, 'Venda ' || created_sale_id::text);
  end loop;

  if item_count = 0 or computed_subtotal <= 0 then
    raise exception 'Venda sem itens validos';
  end if;

  computed_discount := least(greatest(coalesce(p_discount_amount, 0), 0), computed_subtotal);
  if computed_discount >= computed_subtotal then
    raise exception 'O desconto nao pode zerar ou ultrapassar a venda';
  end if;

  computed_total := computed_subtotal - computed_discount;

  if seller_member.role in ('seller', 'seller_cashier') then
    computed_commission_rate := coalesce(seller_member.commission_rate, p_seller_commission_rate, 0);
    computed_commission_amount := round((computed_total * computed_commission_rate) / 100, 2);
  end if;

  update public.sales
    set total = computed_total,
        discount_amount = computed_discount,
        seller_commission_rate = computed_commission_rate,
        seller_commission_amount = computed_commission_amount,
        updated_at = now()
  where id = created_sale_id;

  if p_payment = 'Fiado' then
    insert into public.accounts_receivable (company_id, sale_id, customer_id, amount, due_date, status, description)
    values (
      p_company_id,
      created_sale_id,
      p_customer_id,
      computed_total,
      p_due_date,
      'open',
      'Venda fiado - ' || item_count::text || case when item_count = 1 then ' item' else ' itens' end
    );
  else
    insert into public.cash_movements (company_id, sale_id, user_id, type, description, amount, payment)
    values (
      p_company_id,
      created_sale_id,
      auth.uid(),
      'entrada',
      'Venda realizada - ' || item_count::text || case when item_count = 1 then ' item' else ' itens' end,
      computed_total,
      p_payment
    );
  end if;

  return query
  select created_sale_id, created_at_value, computed_total, computed_status, null::numeric;
end;
$$;

create or replace function public.register_sale_cart(
  p_company_id uuid,
  p_items jsonb,
  p_customer_id uuid,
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
begin
  return query
  select *
  from public.register_sale_cart(
    p_company_id,
    p_items,
    p_customer_id,
    p_payment,
    p_due_date,
    p_seller_id,
    p_seller_commission_rate,
    0
  );
end;
$$;

revoke all on function public.register_sale_cart(uuid, jsonb, uuid, text, date, uuid, numeric, numeric) from public;
revoke all on function public.register_sale_cart(uuid, jsonb, uuid, text, date, uuid, numeric, numeric) from anon;
grant execute on function public.register_sale_cart(uuid, jsonb, uuid, text, date, uuid, numeric, numeric) to authenticated;

revoke all on function public.register_sale_cart(uuid, jsonb, uuid, text, date, uuid, numeric) from public;
revoke all on function public.register_sale_cart(uuid, jsonb, uuid, text, date, uuid, numeric) from anon;
grant execute on function public.register_sale_cart(uuid, jsonb, uuid, text, date, uuid, numeric) to authenticated;
