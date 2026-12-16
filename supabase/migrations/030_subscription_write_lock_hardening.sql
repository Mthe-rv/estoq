create or replace function private.is_subscription_writable(target_company_id uuid)
returns boolean
language sql
security definer
set search_path = public, private
stable
as $$
  select exists (
    select 1
    from public.companies
    where id = target_company_id
      and subscription_status in ('trial', 'active')
  )
$$;

drop trigger if exists subscription_lock_sales_update on public.sales;
create trigger subscription_lock_sales_update
before update or delete on public.sales
for each row execute function private.enforce_subscription_write_lock();

drop trigger if exists subscription_lock_company_users_update on public.company_users;
create trigger subscription_lock_company_users_update
before update or delete on public.company_users
for each row execute function private.enforce_subscription_write_lock();
