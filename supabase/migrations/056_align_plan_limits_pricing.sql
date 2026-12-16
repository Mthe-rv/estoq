-- ESTOQ - Alinha limites comerciais dos planos com a oferta atual.
-- O plano Essencial continua salvo como "starter" para preservar dados e Price IDs.

create or replace function private.max_users_for_plan(plan_name text)
returns integer
language sql
stable
as $$
  select case plan_name
    when 'starter' then 2
    when 'professional' then 5
    else 2147483647
  end
$$;

create or replace function private.max_products_for_plan(plan_name text)
returns integer
language sql
stable
as $$
  select case plan_name
    when 'starter' then 150
    when 'professional' then 300
    else 2147483647
  end
$$;

create or replace function private.effective_company_plan(target_company_id uuid)
returns text
language sql
security definer
set search_path = public, private
stable
as $$
  select case
    when subscription_status = 'trial'
      and coalesce(trial_ends_at, created_at + interval '15 days') > now()
      then 'premium'
    when subscription_status = 'active'
      then coalesce(plan, 'professional')
    else 'starter'
  end
  from public.companies
  where id = target_company_id
$$;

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
  v_effective_plan text;
  v_max_users integer;
  v_active_count integer;
  v_member public.company_users%rowtype;
begin
  if v_user_id is null then
    raise exception 'Usuario nao autenticado.';
  end if;

  select role
  into v_owner_role
  from public.company_users
  where company_id = p_company_id
    and user_id = v_user_id
    and active = true
  limit 1;

  if v_owner_role <> 'owner' then
    raise exception 'Somente o dono pode cadastrar funcionarios.';
  end if;

  if p_role not in ('manager', 'cashier', 'seller_cashier', 'seller') then
    raise exception 'Cargo invalido para funcionario.';
  end if;

  v_effective_plan := private.effective_company_plan(p_company_id);
  v_max_users := private.max_users_for_plan(v_effective_plan);

  select count(*)
  into v_active_count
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

  insert into public.company_users (
    company_id,
    user_id,
    name,
    email,
    role,
    active
  )
  values (
    p_company_id,
    null,
    trim(p_name),
    lower(trim(p_email)),
    p_role,
    true
  )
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

create or replace function private.enforce_product_plan_limit()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_effective_plan text;
  v_max_products integer;
  v_product_count integer;
begin
  v_effective_plan := private.effective_company_plan(new.company_id);
  v_max_products := private.max_products_for_plan(v_effective_plan);

  select count(*)
  into v_product_count
  from public.products
  where company_id = new.company_id;

  if v_product_count >= v_max_products then
    raise exception 'Limite de produtos do plano atingido.';
  end if;

  return new;
end;
$$;

revoke all on function public.add_company_employee(uuid, text, text, text) from public;
revoke all on function public.add_company_employee(uuid, text, text, text) from anon;
revoke all on function public.add_company_employee(uuid, text, text, text) from authenticated;
