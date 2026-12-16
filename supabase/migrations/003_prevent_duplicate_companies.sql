-- ESTOQ - Remove empresas duplicadas de teste e evita recriar empresa para o mesmo usuario.

with ranked_memberships as (
  select
    company_id,
    user_id,
    row_number() over (
      partition by user_id
      order by created_at desc, id desc
    ) as position
  from public.company_users
  where active = true
)
delete from public.companies company
using ranked_memberships membership
where company.id = membership.company_id
  and membership.position > 1;

create unique index if not exists idx_company_users_one_active_company_per_user
on public.company_users(user_id)
where active = true;

create or replace function public.create_company_for_current_user(
  company_name text,
  owner_name text,
  owner_email text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  existing_company_id uuid;
  new_company_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Usuario nao autenticado';
  end if;

  select company_id
    into existing_company_id
  from public.company_users
  where user_id = auth.uid()
    and active = true
  order by created_at desc
  limit 1;

  if existing_company_id is not null then
    return existing_company_id;
  end if;

  insert into public.companies (name, owner_name, plan, subscription_status)
  values (company_name, owner_name, 'professional', 'trial')
  returning id into new_company_id;

  insert into public.company_users (company_id, user_id, name, email, role, active)
  values (new_company_id, auth.uid(), owner_name, owner_email, 'owner', true);

  return new_company_id;
end;
$$;

revoke execute on function public.create_company_for_current_user(text, text, text) from public, anon;
grant execute on function public.create_company_for_current_user(text, text, text) to authenticated;
