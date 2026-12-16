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

  if p_role not in ('manager', 'cashier', 'seller') then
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

create or replace function public.set_company_employee_active(
  p_member_id uuid,
  p_active boolean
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

  select company_id, user_id, role
  into v_company_id, v_target_user_id, v_target_role
  from public.company_users
  where id = p_member_id;

  if v_company_id is null then
    raise exception 'Funcionario nao encontrado.';
  end if;

  if v_target_user_id = v_user_id then
    raise exception 'Voce nao pode bloquear o proprio acesso.';
  end if;

  if v_target_role = 'owner' then
    raise exception 'O proprietario da empresa nao pode ser bloqueado por esta tela.';
  end if;

  select role
  into v_actor_role
  from public.company_users
  where company_id = v_company_id
    and user_id = v_user_id
    and active = true
  limit 1;

  if v_actor_role = 'manager' and v_target_role = 'manager' then
    raise exception 'Gerente nao pode bloquear outro gerente.';
  end if;

  if v_actor_role not in ('owner', 'manager') then
    raise exception 'Seu cargo nao permite bloquear ou ativar funcionarios.';
  end if;

  update public.company_users
  set active = p_active, updated_at = now()
  where id = p_member_id;

  return true;
end;
$$;

create or replace function public.remove_company_employee(p_member_id uuid)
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

  select company_id, user_id, role
  into v_company_id, v_target_user_id, v_target_role
  from public.company_users
  where id = p_member_id;

  if v_company_id is null then
    raise exception 'Funcionario nao encontrado.';
  end if;

  if v_target_user_id = v_user_id then
    raise exception 'Voce nao pode excluir o proprio acesso.';
  end if;

  if v_target_role = 'owner' then
    raise exception 'Nao e possivel excluir o proprietario da empresa por esta tela.';
  end if;

  select role
  into v_actor_role
  from public.company_users
  where company_id = v_company_id
    and user_id = v_user_id
    and active = true
  limit 1;

  if v_actor_role = 'manager' and v_target_role = 'manager' then
    raise exception 'Gerente nao pode excluir outro gerente.';
  end if;

  if v_actor_role not in ('owner', 'manager') then
    raise exception 'Seu cargo nao permite excluir funcionarios.';
  end if;

  delete from public.company_users
  where id = p_member_id;

  return true;
end;
$$;

grant execute on function public.update_company_employee_role(uuid, text) to authenticated;
grant execute on function public.set_company_employee_active(uuid, boolean) to authenticated;
grant execute on function public.remove_company_employee(uuid) to authenticated;
