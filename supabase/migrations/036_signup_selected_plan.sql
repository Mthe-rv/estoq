create or replace function public.create_company_for_current_user(
  company_name text,
  owner_name text,
  owner_email text,
  selected_plan text default 'professional'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_company_name text := nullif(trim(company_name), '');
  v_owner_name text := coalesce(nullif(trim(owner_name), ''), nullif(trim(owner_email), ''), 'Proprietário');
  v_owner_email text := lower(coalesce(nullif(trim(owner_email), ''), auth.jwt() ->> 'email', ''));
  v_selected_plan text := case
    when selected_plan in ('starter', 'professional', 'premium') then selected_plan
    else 'professional'
  end;
  existing_company_id uuid;
  new_company_id uuid;
begin
  if v_user_id is null then
    raise exception 'Usuário não autenticado.';
  end if;

  if v_company_name is null then
    raise exception 'Informe o nome da empresa.';
  end if;

  perform pg_advisory_xact_lock(hashtext(v_user_id::text));

  select company_id
    into existing_company_id
  from public.company_users
  where user_id = v_user_id
    and active = true
  order by created_at desc, id desc
  limit 1;

  if existing_company_id is not null then
    return existing_company_id;
  end if;

  insert into public.companies (name, owner_name, plan, subscription_status)
  values (v_company_name, v_owner_name, v_selected_plan, 'trial')
  returning id into new_company_id;

  insert into public.company_users (company_id, user_id, name, email, role, active)
  values (new_company_id, v_user_id, v_owner_name, v_owner_email, 'owner', true);

  return new_company_id;
end;
$$;

revoke execute on function public.create_company_for_current_user(text, text, text, text) from public, anon;
grant execute on function public.create_company_for_current_user(text, text, text, text) to authenticated;
