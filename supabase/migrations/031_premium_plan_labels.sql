create or replace function public.create_company_for_owner(
  company_name text,
  owner_name text
)
returns uuid
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_user_id uuid := auth.uid();
  v_user_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_company_id uuid;
  v_owner_name text := nullif(trim(owner_name), '');
begin
  if v_user_id is null then
    raise exception 'Usuário não autenticado.';
  end if;

  if nullif(trim(company_name), '') is null then
    raise exception 'Informe o nome da empresa.';
  end if;

  if not exists (
    select 1
    from public.company_users cu
    join public.companies c on c.id = cu.company_id
    where cu.user_id = v_user_id
      and cu.role = 'owner'
      and cu.active = true
      and c.plan = 'premium'
      and c.subscription_status = 'active'
  ) then
    raise exception 'Criar várias empresas está disponível apenas na assinatura Premium ativa.';
  end if;

  insert into public.companies (name, owner_name, plan, subscription_status)
  values (trim(company_name), coalesce(v_owner_name, v_user_email, 'Proprietário'), 'premium', 'active')
  returning id into v_company_id;

  insert into public.company_users (company_id, user_id, name, email, role, active)
  values (
    v_company_id,
    v_user_id,
    coalesce(v_owner_name, v_user_email, 'Proprietário'),
    v_user_email,
    'owner',
    true
  );

  return v_company_id;
end;
$$;

revoke all on function public.create_company_for_owner(text, text) from public;
revoke all on function public.create_company_for_owner(text, text) from anon;
grant execute on function public.create_company_for_owner(text, text) to authenticated;
