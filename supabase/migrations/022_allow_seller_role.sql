create or replace function public.add_company_employee(
  p_company_id uuid,
  p_name text,
  p_email text,
  p_role text
)
returns table (
  member_id uuid,
  member_name text,
  member_email text,
  member_role text,
  member_active boolean
)
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_user_id uuid := auth.uid();
  v_owner_role text;
  v_plan text;
  v_max_users integer;
  v_active_count integer;
  v_member public.company_users%rowtype;
begin
  if v_user_id is null then
    raise exception 'Usuario nao autenticado.';
  end if;

  select role into v_owner_role
  from public.company_users
  where company_id = p_company_id
    and user_id = v_user_id
    and active = true
  limit 1;

  if v_owner_role <> 'owner' then
    raise exception 'Somente o proprietario pode cadastrar funcionarios.';
  end if;

  if p_role not in ('manager', 'cashier', 'seller') then
    raise exception 'Cargo invalido para funcionario.';
  end if;

  select plan into v_plan
  from public.companies
  where id = p_company_id;

  v_max_users := case v_plan
    when 'starter' then 2
    when 'professional' then 5
    else 2147483647
  end;

  select count(*) into v_active_count
  from public.company_users
  where company_id = p_company_id
    and active = true;

  if not exists (
    select 1
    from public.company_users
    where company_id = p_company_id
      and lower(email) = lower(trim(p_email))
  ) and v_active_count >= v_max_users then
    raise exception 'Limite de usuarios do plano atingido.';
  end if;

  insert into public.company_users (company_id, user_id, name, email, role, active)
  values (p_company_id, null, trim(p_name), lower(trim(p_email)), p_role, true)
  on conflict (company_id, email)
  do update set
    name = excluded.name,
    role = excluded.role,
    active = true,
    updated_at = now()
  returning * into v_member;

  return query
  select v_member.id, v_member.name, v_member.email, v_member.role, v_member.active;
end;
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
begin
  if v_user_id is null then
    raise exception 'Usuario nao autenticado.';
  end if;

  if p_role not in ('owner', 'manager', 'cashier', 'seller') then
    raise exception 'Cargo invalido.';
  end if;

  select company_id, user_id
  into v_company_id, v_target_user_id
  from public.company_users
  where id = p_member_id;

  if v_company_id is null then
    raise exception 'Funcionario nao encontrado.';
  end if;

  if v_target_user_id = v_user_id then
    raise exception 'Voce nao pode alterar o proprio cargo.';
  end if;

  if not exists (
    select 1
    from public.company_users
    where company_id = v_company_id
      and user_id = v_user_id
      and role = 'owner'
      and active = true
  ) then
    raise exception 'Somente o proprietario pode alterar permissoes.';
  end if;

  update public.company_users
  set role = p_role, updated_at = now()
  where id = p_member_id;

  return true;
end;
$$;
