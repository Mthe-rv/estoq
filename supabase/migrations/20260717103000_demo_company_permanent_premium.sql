-- ESTOQ - Libera a conta demo oficial como Premium permanente.
-- A flag demo_access e tratada como campo sensivel e nao pode ser alterada pelo app.

alter table public.companies
  add column if not exists demo_access boolean not null default false;

update public.companies c
set
  demo_access = true,
  plan = 'premium',
  subscription_status = 'active',
  trial_ends_at = null,
  stripe_cancel_at_period_end = false,
  stripe_cancel_at = null,
  stripe_canceled_at = null,
  updated_at = now()
from public.company_users cu
where cu.company_id = c.id
  and cu.role = 'owner'
  and lower(cu.email) = 'demo@estoqq.com.br';

create or replace function private.is_demo_company(target_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, private
as $$
  select coalesce(demo_access, false)
  from public.companies
  where id = target_company_id
$$;

create or replace function private.effective_company_plan(target_company_id uuid)
returns text
language sql
security definer
set search_path = public, private
stable
as $$
  select case
    when coalesce(demo_access, false) then 'premium'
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
      and (
        coalesce(demo_access, false)
        or subscription_status = 'active'
        or (
          subscription_status = 'trial'
          and coalesce(trial_ends_at, created_at + interval '15 days') > now()
        )
      )
  )
$$;

create or replace function private.prevent_direct_billing_column_update()
returns trigger
language plpgsql
security invoker
set search_path = public, private
as $$
declare
  request_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
begin
  if tg_op <> 'UPDATE' then
    return new;
  end if;

  if request_role = 'service_role' or current_user = 'postgres' then
    return new;
  end if;

  if old.plan is distinct from new.plan
    or old.subscription_status is distinct from new.subscription_status
    or old.trial_ends_at is distinct from new.trial_ends_at
    or old.demo_access is distinct from new.demo_access
    or old.stripe_customer_id is distinct from new.stripe_customer_id
    or old.stripe_subscription_id is distinct from new.stripe_subscription_id
    or old.stripe_price_id is distinct from new.stripe_price_id
    or old.stripe_checkout_session_id is distinct from new.stripe_checkout_session_id
    or old.stripe_current_period_end is distinct from new.stripe_current_period_end
    or old.stripe_cancel_at_period_end is distinct from new.stripe_cancel_at_period_end
    or old.stripe_cancel_at is distinct from new.stripe_cancel_at
    or old.stripe_canceled_at is distinct from new.stripe_canceled_at
  then
    raise exception 'Campos de assinatura so podem ser alterados pelo backend de cobranca.';
  end if;

  return new;
end;
$$;

comment on column public.companies.demo_access is
  'Libera Premium permanente somente para empresa demo oficial. Campo sensivel, bloqueado para usuarios comuns.';
