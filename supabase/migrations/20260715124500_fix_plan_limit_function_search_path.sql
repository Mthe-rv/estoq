-- ESTOQ - Corrige search_path mutavel em helpers privados de limite de planos.

create or replace function private.max_users_for_plan(plan_name text)
returns integer
language sql
stable
set search_path = private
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
set search_path = private
as $$
  select case plan_name
    when 'starter' then 150
    when 'professional' then 300
    else 2147483647
  end
$$;
