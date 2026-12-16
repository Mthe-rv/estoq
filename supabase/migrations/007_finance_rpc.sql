create or replace function public.receive_account_receivable(
  p_receivable_id uuid,
  p_payment text
)
returns table (
  receivable_id uuid,
  cash_movement_id uuid,
  received_amount numeric
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_receivable public.accounts_receivable%rowtype;
  v_cash_id uuid;
begin
  if v_user_id is null then
    raise exception 'Usuario nao autenticado.';
  end if;

  select *
  into v_receivable
  from public.accounts_receivable
  where id = p_receivable_id
  for update;

  if not found then
    raise exception 'Conta a receber nao encontrada.';
  end if;

  if not private.is_manager_or_owner(v_receivable.company_id) then
    raise exception 'Sem permissao para receber esta conta.';
  end if;

  if v_receivable.status <> 'open' then
    raise exception 'Esta conta nao esta em aberto.';
  end if;

  update public.accounts_receivable
  set
    status = 'paid',
    paid_at = now(),
    payment = p_payment,
    updated_at = now()
  where id = p_receivable_id;

  if v_receivable.sale_id is not null then
    update public.sales
    set status = 'paid'
    where id = v_receivable.sale_id;
  end if;

  insert into public.cash_movements (
    company_id,
    sale_id,
    user_id,
    type,
    description,
    amount,
    payment
  )
  values (
    v_receivable.company_id,
    v_receivable.sale_id,
    v_user_id,
    'entrada',
    coalesce(v_receivable.description, 'Recebimento fiado'),
    v_receivable.amount,
    p_payment
  )
  returning id into v_cash_id;

  return query
  select p_receivable_id, v_cash_id, v_receivable.amount;
end;
$$;

revoke all on function public.receive_account_receivable(uuid, text) from public;
revoke all on function public.receive_account_receivable(uuid, text) from anon;
grant execute on function public.receive_account_receivable(uuid, text) to authenticated;
