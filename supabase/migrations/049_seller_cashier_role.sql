-- Adiciona o cargo combinado Vendedor/Caixa e separa vendedor comum de fechamento de venda.

alter table public.company_users
  drop constraint if exists company_users_role_check;

alter table public.company_users
  add constraint company_users_role_check
  check (role in ('owner', 'manager', 'cashier', 'seller_cashier', 'seller'));

create or replace function private.can_sell(target_company_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select private.user_company_role(target_company_id) in ('owner', 'manager', 'cashier', 'seller_cashier')
$$;

create or replace function private.can_manage_cash(target_company_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select private.user_company_role(target_company_id) in ('owner', 'manager', 'cashier', 'seller_cashier')
$$;

create or replace function private.can_manage_customers(target_company_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select private.user_company_role(target_company_id) in ('owner', 'manager', 'cashier', 'seller_cashier', 'seller')
$$;

create or replace function private.can_read_finance(target_company_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select private.user_company_role(target_company_id) in ('owner', 'manager', 'cashier', 'seller_cashier')
$$;

create or replace function public.update_company_employee_role(
  p_member_id uuid,
  p_role text
)
returns boolean
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_user_id uuid := auth.uid();
  v_company_id uuid;
  v_target_user_id uuid;
  v_target_role text;
  v_actor_role text;
begin
  if v_user_id is null then
    raise exception 'Usuario nao autenticado.';
  end if;

  if p_role not in ('manager', 'cashier', 'seller_cashier', 'seller') then
    raise exception 'Cargo invalido para funcionario.';
  end if;

  select company_id, user_id, role
  into v_company_id, v_target_user_id, v_target_role
  from public.company_users
  where id = p_member_id;

  if v_company_id is null then
    raise exception 'Funcionario nao encontrado.';
  end if;

  if v_target_user_id = v_user_id then
    raise exception 'Voce nao pode alterar o proprio cargo.';
  end if;

  if v_target_role = 'owner' then
    raise exception 'O proprietario da empresa nao pode ser alterado por esta tela.';
  end if;

  select role
  into v_actor_role
  from public.company_users
  where company_id = v_company_id
    and user_id = v_user_id
    and active = true
  limit 1;

  if v_actor_role = 'owner' then
    update public.company_users
    set role = p_role, updated_at = now()
    where id = p_member_id;
    return true;
  end if;

  if v_actor_role = 'manager' then
    if v_target_role = 'manager' or p_role = 'manager' then
      raise exception 'Gerente nao pode alterar gerentes nem criar acesso de gerente.';
    end if;

    update public.company_users
    set role = p_role, updated_at = now()
    where id = p_member_id;
    return true;
  end if;

  raise exception 'Seu cargo nao permite alterar permissoes.';
end;
$$;

grant execute on function public.update_company_employee_role(uuid, text) to authenticated;
