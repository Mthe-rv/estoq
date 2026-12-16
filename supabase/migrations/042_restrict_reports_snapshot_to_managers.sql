create or replace function public.get_reports_snapshot(
  p_company_id uuid,
  p_period text default 'month'
)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_start timestamptz;
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Usuario nao autenticado.';
  end if;

  if not private.is_manager_or_owner(p_company_id) then
    raise exception 'Sem permissao para consultar relatorios.';
  end if;

  v_start := case p_period
    when 'day' then date_trunc('day', now())
    when 'week' then date_trunc('week', now())
    when 'month' then date_trunc('month', now())
    when 'year' then date_trunc('year', now())
    else null
  end;

  with filtered_sales as (
    select *
    from public.sales
    where company_id = p_company_id
      and status not in ('canceled', 'refunded')
      and (v_start is null or created_at >= v_start)
  ),
  sale_costs as (
    select
      si.sale_id,
      sum(si.qty * si.cost) as cost_total
    from public.sale_items si
    join filtered_sales fs on fs.id = si.sale_id
    group by si.sale_id
  ),
  metrics as (
    select
      coalesce(sum(fs.total), 0) as gross,
      coalesce(sum(case when fs.status <> 'pending' then fs.total else 0 end), 0) as received,
      coalesce((select sum(amount) from public.accounts_receivable ar where ar.company_id = p_company_id and ar.status = 'open' and (v_start is null or ar.created_at >= v_start)), 0) as pending,
      coalesce(sum(sc.cost_total), 0) as cost,
      count(fs.id) as sales_count
    from filtered_sales fs
    left join sale_costs sc on sc.sale_id = fs.id
  ),
  stock_metrics as (
    select
      coalesce(sum(cost * stock), 0) as stock_cost,
      coalesce(sum(price * stock), 0) as stock_sale_value,
      count(*) filter (where stock <= min_stock) as low_stock_count
    from public.products
    where company_id = p_company_id
  ),
  top_products as (
    select
      si.product_id,
      coalesce(p.name, 'Produto removido') as product_name,
      sum(si.qty) as qty,
      sum(si.qty * si.price) as total
    from public.sale_items si
    join filtered_sales fs on fs.id = si.sale_id
    left join public.products p on p.id = si.product_id
    group by si.product_id, p.name
    order by sum(si.qty) desc
    limit 8
  ),
  payment_rows as (
    select
      payment,
      count(*) as count,
      sum(total) as total
    from filtered_sales
    group by payment
    order by sum(total) desc
  ),
  recent_sales as (
    select
      fs.id,
      fs.created_at,
      fs.customer_id,
      coalesce(c.name, 'Cliente avulso') as customer_name,
      fs.payment,
      fs.status,
      fs.total,
      coalesce((
        select p.name
        from public.sale_items si
        left join public.products p on p.id = si.product_id
        where si.sale_id = fs.id
        order by si.created_at asc
        limit 1
      ), 'Produto removido') as product_name
    from filtered_sales fs
    left join public.customers c on c.id = fs.customer_id
    order by fs.created_at desc
    limit 12
  ),
  low_stock as (
    select id, name, category, stock, min_stock
    from public.products
    where company_id = p_company_id
      and stock <= min_stock
    order by stock asc, name asc
    limit 12
  )
  select jsonb_build_object(
    'period', p_period,
    'generatedAt', now(),
    'metrics', jsonb_build_object(
      'gross', m.gross,
      'received', m.received,
      'pending', m.pending,
      'cost', m.cost,
      'profit', m.gross - m.cost,
      'margin', case when m.gross > 0 then round(((m.gross - m.cost) / m.gross) * 100) else 0 end,
      'salesCount', m.sales_count,
      'stockCost', sm.stock_cost,
      'stockSaleValue', sm.stock_sale_value,
      'lowStockCount', sm.low_stock_count
    ),
    'topProducts', coalesce((select jsonb_agg(jsonb_build_object('productId', product_id, 'productName', product_name, 'qty', qty, 'total', total)) from top_products), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('payment', payment, 'count', count, 'total', total)) from payment_rows), '[]'::jsonb),
    'sales', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'date', created_at, 'customerId', customer_id, 'customerName', customer_name, 'productName', product_name, 'payment', payment, 'status', status, 'total', total)) from recent_sales), '[]'::jsonb),
    'lowStock', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'category', category, 'stock', stock, 'minStock', min_stock)) from low_stock), '[]'::jsonb)
  )
  into v_result
  from metrics m
  cross join stock_metrics sm;

  return v_result;
end;
$$;

revoke all on function public.get_reports_snapshot(uuid, text) from public;
revoke all on function public.get_reports_snapshot(uuid, text) from anon;
grant execute on function public.get_reports_snapshot(uuid, text) to authenticated;
