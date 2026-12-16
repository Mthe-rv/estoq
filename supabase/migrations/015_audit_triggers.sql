create or replace function private.audit_actor_id(fallback_user_id uuid default null)
returns uuid
language sql
stable
set search_path = public, private
as $$
  select coalesce(auth.uid(), fallback_user_id)
$$;

create or replace function private.write_audit_log(
  p_company_id uuid,
  p_user_id uuid,
  p_action text,
  p_detail text,
  p_tone text default 'info'
)
returns void
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if p_company_id is null or nullif(trim(coalesce(p_action, '')), '') is null then
    return;
  end if;

  insert into public.audit_logs (
    company_id,
    user_id,
    action,
    detail,
    tone
  )
  values (
    p_company_id,
    p_user_id,
    p_action,
    left(coalesce(p_detail, ''), 500),
    coalesce(nullif(p_tone, ''), 'info')
  );
end;
$$;

create or replace function private.audit_products()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if tg_op = 'INSERT' then
    perform private.write_audit_log(new.company_id, private.audit_actor_id(), 'Produto cadastrado', new.name, 'success');
    return new;
  elsif tg_op = 'UPDATE' then
    if old.name is distinct from new.name
      or old.price is distinct from new.price
      or old.cost is distinct from new.cost
      or old.stock is distinct from new.stock
      or old.min_stock is distinct from new.min_stock
      or old.active is distinct from new.active then
      perform private.write_audit_log(new.company_id, private.audit_actor_id(), 'Produto atualizado', new.name, 'info');
    end if;
    return new;
  elsif tg_op = 'DELETE' then
    perform private.write_audit_log(old.company_id, private.audit_actor_id(), 'Produto removido', old.name, 'warning');
    return old;
  end if;

  return null;
end;
$$;

create or replace function private.audit_customers()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if tg_op = 'INSERT' then
    perform private.write_audit_log(new.company_id, private.audit_actor_id(), 'Cliente cadastrado', new.name, 'success');
    return new;
  elsif tg_op = 'UPDATE' then
    perform private.write_audit_log(new.company_id, private.audit_actor_id(), 'Cliente atualizado', new.name, 'info');
    return new;
  elsif tg_op = 'DELETE' then
    perform private.write_audit_log(old.company_id, private.audit_actor_id(), 'Cliente removido', old.name, 'warning');
    return old;
  end if;

  return null;
end;
$$;

create or replace function private.audit_suppliers()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if tg_op = 'INSERT' then
    perform private.write_audit_log(new.company_id, private.audit_actor_id(), 'Fornecedor cadastrado', new.name, 'success');
    return new;
  elsif tg_op = 'UPDATE' then
    perform private.write_audit_log(new.company_id, private.audit_actor_id(), 'Fornecedor atualizado', new.name, 'info');
    return new;
  elsif tg_op = 'DELETE' then
    perform private.write_audit_log(old.company_id, private.audit_actor_id(), 'Fornecedor removido', old.name, 'warning');
    return old;
  end if;

  return null;
end;
$$;

create or replace function private.audit_company_users()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if tg_op = 'INSERT' then
    perform private.write_audit_log(new.company_id, private.audit_actor_id(), 'Funcionario cadastrado', new.name || ' - ' || new.email, 'success');
    return new;
  elsif tg_op = 'UPDATE' then
    if old.role is distinct from new.role then
      perform private.write_audit_log(new.company_id, private.audit_actor_id(), 'Permissao alterada', new.name || ' agora e ' || new.role, 'warning');
    elsif old.active is distinct from new.active then
      perform private.write_audit_log(new.company_id, private.audit_actor_id(), case when new.active then 'Funcionario ativado' else 'Funcionario bloqueado' end, new.name, 'warning');
    elsif old.user_id is distinct from new.user_id then
      perform private.write_audit_log(new.company_id, private.audit_actor_id(new.user_id), 'Funcionario vinculou acesso', new.name || ' - ' || new.email, 'success');
    elsif old.name is distinct from new.name or old.email is distinct from new.email then
      perform private.write_audit_log(new.company_id, private.audit_actor_id(), 'Funcionario atualizado', new.name || ' - ' || new.email, 'info');
    end if;
    return new;
  end if;

  return null;
end;
$$;

create or replace function private.audit_sales()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if tg_op = 'INSERT' then
    perform private.write_audit_log(new.company_id, private.audit_actor_id(new.user_id), 'Venda registrada', 'Total R$ ' || to_char(new.total, 'FM999G999G990D00') || ' - ' || new.payment, 'success');
    return new;
  elsif tg_op = 'UPDATE' and old.status is distinct from new.status then
    perform private.write_audit_log(new.company_id, private.audit_actor_id(new.user_id), case when new.status = 'refunded' then 'Venda estornada' else 'Venda cancelada' end, coalesce(new.canceled_reason, 'Venda ' || new.id), 'warning');
    return new;
  end if;

  return new;
end;
$$;

create or replace function private.audit_stock_movements()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_product_name text;
begin
  select name into v_product_name from public.products where id = new.product_id;

  perform private.write_audit_log(
    new.company_id,
    private.audit_actor_id(new.user_id),
    case new.type
      when 'entrada' then 'Entrada de estoque'
      when 'saida' then 'Saida de estoque'
      when 'transferencia' then 'Transferencia de estoque'
      else 'Movimento de estoque'
    end,
    coalesce(v_product_name, 'Produto') || ' - ' || new.qty || ' un. - ' || coalesce(new.reason, ''),
    case when new.type = 'saida' then 'warning' else 'success' end
  );

  return new;
end;
$$;

create or replace function private.audit_cash_movements()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  perform private.write_audit_log(
    new.company_id,
    private.audit_actor_id(new.user_id),
    case when new.type = 'entrada' then 'Entrada no caixa' else 'Saida do caixa' end,
    coalesce(new.description, 'Movimento de caixa') || ' - R$ ' || to_char(new.amount, 'FM999G999G990D00'),
    case when new.type = 'entrada' then 'success' else 'warning' end
  );

  return new;
end;
$$;

create or replace function private.audit_purchases()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_product_name text;
begin
  select name into v_product_name from public.products where id = new.product_id;

  perform private.write_audit_log(
    new.company_id,
    private.audit_actor_id(new.user_id),
    'Compra registrada',
    coalesce(v_product_name, 'Produto') || ' - ' || new.qty || ' un. - R$ ' || to_char(new.total, 'FM999G999G990D00'),
    'success'
  );

  return new;
end;
$$;

create or replace function private.audit_cash_closings()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  perform private.write_audit_log(
    new.company_id,
    private.audit_actor_id(new.user_id),
    'Fechamento de caixa',
    coalesce(new.responsible, 'Responsavel nao informado') || ' - diferenca R$ ' || to_char(new.difference, 'FM999G999G990D00'),
    case when new.difference = 0 then 'success' else 'warning' end
  );

  return new;
end;
$$;

create or replace function private.audit_fiscal_invoices()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if tg_op = 'INSERT' then
    perform private.write_audit_log(new.company_id, private.audit_actor_id(new.created_by), 'Nota fiscal preparada', new.model || ' serie ' || new.series || ' numero ' || new.number, 'success');
    return new;
  elsif tg_op = 'UPDATE' and old.status is distinct from new.status then
    perform private.write_audit_log(new.company_id, private.audit_actor_id(new.created_by), 'Status fiscal atualizado', new.status || coalesce(' - ' || new.error_message, ''), case when new.status in ('rejected', 'canceled') then 'warning' else 'success' end);
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists audit_products on public.products;
create trigger audit_products
after insert or update or delete on public.products
for each row execute function private.audit_products();

drop trigger if exists audit_customers on public.customers;
create trigger audit_customers
after insert or update or delete on public.customers
for each row execute function private.audit_customers();

drop trigger if exists audit_suppliers on public.suppliers;
create trigger audit_suppliers
after insert or update or delete on public.suppliers
for each row execute function private.audit_suppliers();

drop trigger if exists audit_company_users on public.company_users;
create trigger audit_company_users
after insert or update on public.company_users
for each row execute function private.audit_company_users();

drop trigger if exists audit_sales on public.sales;
create trigger audit_sales
after insert or update on public.sales
for each row execute function private.audit_sales();

drop trigger if exists audit_stock_movements on public.stock_movements;
create trigger audit_stock_movements
after insert on public.stock_movements
for each row execute function private.audit_stock_movements();

drop trigger if exists audit_cash_movements on public.cash_movements;
create trigger audit_cash_movements
after insert on public.cash_movements
for each row execute function private.audit_cash_movements();

drop trigger if exists audit_purchases on public.purchases;
create trigger audit_purchases
after insert on public.purchases
for each row execute function private.audit_purchases();

drop trigger if exists audit_cash_closings on public.cash_closings;
create trigger audit_cash_closings
after insert on public.cash_closings
for each row execute function private.audit_cash_closings();

drop trigger if exists audit_fiscal_invoices on public.fiscal_invoices;
create trigger audit_fiscal_invoices
after insert or update on public.fiscal_invoices
for each row execute function private.audit_fiscal_invoices();
