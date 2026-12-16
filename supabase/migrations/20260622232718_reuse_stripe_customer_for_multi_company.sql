drop index if exists public.idx_companies_stripe_customer_id;
drop index if exists public.idx_companies_stripe_subscription_id;

create index if not exists idx_companies_stripe_customer_id
on public.companies(stripe_customer_id)
where stripe_customer_id is not null;

create index if not exists idx_companies_stripe_subscription_id
on public.companies(stripe_subscription_id)
where stripe_subscription_id is not null;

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
  v_company_name text := trim(company_name);
  v_source_company record;
  v_trial_ends_at timestamptz;
begin
  if v_user_id is null then
    raise exception 'Usuario nao autenticado.';
  end if;

  if nullif(v_company_name, '') is null then
    raise exception 'Informe o nome da empresa.';
  end if;

  select
    c.plan,
    c.subscription_status,
    c.trial_ends_at,
    c.created_at,
    c.stripe_customer_id,
    c.stripe_subscription_id,
    c.stripe_price_id,
    c.stripe_checkout_session_id,
    c.stripe_current_period_end,
    c.stripe_cancel_at_period_end,
    c.stripe_cancel_at,
    c.stripe_canceled_at
    into v_source_company
  from public.company_users cu
  join public.companies c on c.id = cu.company_id
  where cu.user_id = v_user_id
    and cu.role = 'owner'
    and cu.active = true
    and (
      (c.plan = 'premium' and c.subscription_status = 'active')
      or (
        c.subscription_status = 'trial'
        and coalesce(c.trial_ends_at, c.created_at + interval '15 days') > now()
      )
    )
  order by
    case when c.stripe_subscription_id is not null then 0 else 1 end,
    c.created_at asc
  limit 1;

  if not found then
    raise exception 'Criar varias empresas esta disponivel apenas no teste ativo ou na assinatura Premium ativa.';
  end if;

  v_trial_ends_at := coalesce(
    v_source_company.trial_ends_at,
    v_source_company.stripe_current_period_end,
    v_source_company.created_at + interval '15 days'
  );

  select c.id
    into v_company_id
  from public.company_users cu
  join public.companies c on c.id = cu.company_id
  where cu.user_id = v_user_id
    and cu.role = 'owner'
    and cu.active = true
    and lower(trim(c.name)) = lower(v_company_name)
  order by c.created_at asc
  limit 1;

  if v_company_id is not null then
    return v_company_id;
  end if;

  insert into public.companies (
    name,
    owner_name,
    plan,
    subscription_status,
    trial_ends_at,
    stripe_customer_id,
    stripe_subscription_id,
    stripe_price_id,
    stripe_checkout_session_id,
    stripe_current_period_end,
    stripe_cancel_at_period_end,
    stripe_cancel_at,
    stripe_canceled_at
  )
  values (
    v_company_name,
    coalesce(v_owner_name, v_user_email, 'Proprietario'),
    coalesce(v_source_company.plan, 'premium'),
    coalesce(v_source_company.subscription_status, 'trial'),
    v_trial_ends_at,
    v_source_company.stripe_customer_id,
    v_source_company.stripe_subscription_id,
    v_source_company.stripe_price_id,
    v_source_company.stripe_checkout_session_id,
    v_source_company.stripe_current_period_end,
    coalesce(v_source_company.stripe_cancel_at_period_end, false),
    v_source_company.stripe_cancel_at,
    v_source_company.stripe_canceled_at
  )
  returning id into v_company_id;

  insert into public.company_users (company_id, user_id, name, email, role, active)
  values (
    v_company_id,
    v_user_id,
    coalesce(v_owner_name, v_user_email, 'Proprietario'),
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

-- Corrige empresas ja criadas pelo mesmo dono sem dados de cobranca,
-- reaproveitando o cliente/assinatura principal em vez de criar clientes duplicados na Stripe.
with owner_billing as (
  select distinct on (cu.user_id)
    cu.user_id,
    c.plan,
    c.subscription_status,
    c.trial_ends_at,
    c.stripe_customer_id,
    c.stripe_subscription_id,
    c.stripe_price_id,
    c.stripe_checkout_session_id,
    c.stripe_current_period_end,
    c.stripe_cancel_at_period_end,
    c.stripe_cancel_at,
    c.stripe_canceled_at
  from public.company_users cu
  join public.companies c on c.id = cu.company_id
  where cu.user_id is not null
    and cu.role = 'owner'
    and cu.active = true
    and c.stripe_customer_id is not null
  order by
    cu.user_id,
    case when c.stripe_subscription_id is not null then 0 else 1 end,
    c.created_at asc
)
update public.companies c
set
  plan = coalesce(nullif(c.plan, ''), owner_billing.plan),
  subscription_status = coalesce(nullif(c.subscription_status, ''), owner_billing.subscription_status),
  trial_ends_at = coalesce(c.trial_ends_at, owner_billing.trial_ends_at),
  stripe_customer_id = owner_billing.stripe_customer_id,
  stripe_subscription_id = coalesce(c.stripe_subscription_id, owner_billing.stripe_subscription_id),
  stripe_price_id = coalesce(c.stripe_price_id, owner_billing.stripe_price_id),
  stripe_checkout_session_id = coalesce(c.stripe_checkout_session_id, owner_billing.stripe_checkout_session_id),
  stripe_current_period_end = coalesce(c.stripe_current_period_end, owner_billing.stripe_current_period_end),
  stripe_cancel_at_period_end = coalesce(c.stripe_cancel_at_period_end, owner_billing.stripe_cancel_at_period_end, false),
  stripe_cancel_at = coalesce(c.stripe_cancel_at, owner_billing.stripe_cancel_at),
  stripe_canceled_at = coalesce(c.stripe_canceled_at, owner_billing.stripe_canceled_at),
  updated_at = now()
from public.company_users cu
join owner_billing on owner_billing.user_id = cu.user_id
where cu.company_id = c.id
  and cu.user_id is not null
  and cu.role = 'owner'
  and cu.active = true
  and c.stripe_customer_id is null;
