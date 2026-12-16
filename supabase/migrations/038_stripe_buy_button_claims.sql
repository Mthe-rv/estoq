create table if not exists public.stripe_pending_subscriptions (
  id uuid primary key default gen_random_uuid(),
  customer_email text not null,
  customer_name text,
  stripe_customer_id text,
  stripe_subscription_id text,
  stripe_checkout_session_id text,
  stripe_price_id text,
  plan text check (plan in ('starter', 'professional', 'premium')),
  subscription_status text,
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  payload jsonb not null default '{}'::jsonb,
  claimed_company_id uuid references public.companies(id) on delete set null,
  claimed_user_id uuid,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_stripe_pending_subscription_id
on public.stripe_pending_subscriptions(stripe_subscription_id)
where stripe_subscription_id is not null;

create unique index if not exists idx_stripe_pending_checkout_session_id
on public.stripe_pending_subscriptions(stripe_checkout_session_id)
where stripe_checkout_session_id is not null;

create index if not exists idx_stripe_pending_email_claimed
on public.stripe_pending_subscriptions(lower(customer_email), claimed_at, created_at desc);

alter table public.stripe_pending_subscriptions enable row level security;

revoke all on public.stripe_pending_subscriptions from anon;
revoke all on public.stripe_pending_subscriptions from authenticated;

drop trigger if exists set_stripe_pending_subscriptions_updated_at on public.stripe_pending_subscriptions;
create trigger set_stripe_pending_subscriptions_updated_at
before update on public.stripe_pending_subscriptions
for each row execute function public.set_updated_at();

create or replace function private.attach_pending_stripe_subscription(
  target_company_id uuid,
  target_user_id uuid,
  target_email text,
  fallback_plan text default 'professional'
)
returns boolean
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_pending public.stripe_pending_subscriptions%rowtype;
  v_plan text;
  v_status text;
begin
  if target_company_id is null or target_user_id is null or nullif(trim(target_email), '') is null then
    return false;
  end if;

  select *
    into v_pending
  from public.stripe_pending_subscriptions
  where lower(customer_email) = lower(trim(target_email))
    and claimed_at is null
  order by created_at desc
  limit 1
  for update skip locked;

  if not found then
    return false;
  end if;

  v_plan := case
    when v_pending.plan in ('starter', 'professional', 'premium') then v_pending.plan
    when fallback_plan in ('starter', 'professional', 'premium') then fallback_plan
    else 'professional'
  end;

  v_status := case
    when v_pending.subscription_status in ('active', 'trial', 'past_due', 'blocked', 'canceled') then v_pending.subscription_status
    when v_pending.subscription_status = 'trialing' then 'trial'
    else 'active'
  end;

  update public.companies
  set
    plan = v_plan,
    subscription_status = v_status,
    stripe_customer_id = coalesce(v_pending.stripe_customer_id, stripe_customer_id),
    stripe_subscription_id = coalesce(v_pending.stripe_subscription_id, stripe_subscription_id),
    stripe_price_id = coalesce(v_pending.stripe_price_id, stripe_price_id),
    stripe_checkout_session_id = coalesce(v_pending.stripe_checkout_session_id, stripe_checkout_session_id),
    stripe_current_period_end = coalesce(v_pending.current_period_end, stripe_current_period_end),
    trial_ends_at = coalesce(v_pending.trial_ends_at, trial_ends_at, now() + interval '15 days'),
    updated_at = now()
  where id = target_company_id;

  update public.stripe_pending_subscriptions
  set
    claimed_company_id = target_company_id,
    claimed_user_id = target_user_id,
    claimed_at = now(),
    updated_at = now()
  where id = v_pending.id;

  return true;
end;
$$;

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
begin
  return public.create_company_for_current_user(company_name, owner_name, owner_email, 'professional');
end;
$$;

create or replace function public.create_company_for_current_user(
  company_name text,
  owner_name text,
  owner_email text,
  selected_plan text default 'professional'
)
returns uuid
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_user_id uuid := auth.uid();
  v_company_name text := nullif(trim(company_name), '');
  v_owner_name text := coalesce(nullif(trim(owner_name), ''), nullif(trim(owner_email), ''), 'Proprietario');
  v_owner_email text := lower(coalesce(nullif(trim(owner_email), ''), auth.jwt() ->> 'email', ''));
  v_selected_plan text := case
    when selected_plan in ('starter', 'professional', 'premium') then selected_plan
    else 'professional'
  end;
  existing_company_id uuid;
  new_company_id uuid;
begin
  if v_user_id is null then
    raise exception 'Usuario nao autenticado.';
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
    perform private.attach_pending_stripe_subscription(existing_company_id, v_user_id, v_owner_email, v_selected_plan);
    return existing_company_id;
  end if;

  insert into public.companies (name, owner_name, plan, subscription_status, trial_ends_at)
  values (v_company_name, v_owner_name, v_selected_plan, 'trial', now() + interval '15 days')
  returning id into new_company_id;

  insert into public.company_users (company_id, user_id, name, email, role, active)
  values (new_company_id, v_user_id, v_owner_name, v_owner_email, 'owner', true);

  perform private.attach_pending_stripe_subscription(new_company_id, v_user_id, v_owner_email, v_selected_plan);

  return new_company_id;
end;
$$;

create or replace function public.claim_pending_paid_subscription(
  company_name text default null,
  owner_name text default null,
  selected_plan text default 'professional'
)
returns uuid
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_user_id uuid := auth.uid();
  v_user_email text := lower(auth.jwt() ->> 'email');
  v_pending public.stripe_pending_subscriptions%rowtype;
  v_company_name text;
  v_owner_name text;
  v_plan text;
  v_existing_company_id uuid;
  v_company_id uuid;
begin
  if v_user_id is null or nullif(v_user_email, '') is null then
    raise exception 'Usuario nao autenticado.';
  end if;

  perform pg_advisory_xact_lock(hashtext(v_user_id::text));

  select company_id
    into v_existing_company_id
  from public.company_users
  where user_id = v_user_id
    and active = true
  order by created_at desc, id desc
  limit 1;

  if v_existing_company_id is not null then
    perform private.attach_pending_stripe_subscription(v_existing_company_id, v_user_id, v_user_email, selected_plan);
    return v_existing_company_id;
  end if;

  select *
    into v_pending
  from public.stripe_pending_subscriptions
  where lower(customer_email) = v_user_email
    and claimed_at is null
  order by created_at desc
  limit 1
  for update skip locked;

  if not found then
    raise exception 'Nenhuma assinatura pendente foi encontrada para este e-mail.';
  end if;

  v_plan := case
    when v_pending.plan in ('starter', 'professional', 'premium') then v_pending.plan
    when selected_plan in ('starter', 'professional', 'premium') then selected_plan
    else 'professional'
  end;

  v_company_name := coalesce(
    nullif(trim(company_name), ''),
    nullif(trim(v_pending.customer_name), ''),
    split_part(v_user_email, '@', 1),
    'Minha empresa'
  );

  v_owner_name := coalesce(
    nullif(trim(owner_name), ''),
    nullif(trim(v_pending.customer_name), ''),
    split_part(v_user_email, '@', 1),
    'Proprietario'
  );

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
    stripe_current_period_end
  )
  values (
    v_company_name,
    v_owner_name,
    v_plan,
    coalesce(nullif(v_pending.subscription_status, ''), 'active'),
    coalesce(v_pending.trial_ends_at, now() + interval '15 days'),
    v_pending.stripe_customer_id,
    v_pending.stripe_subscription_id,
    v_pending.stripe_price_id,
    v_pending.stripe_checkout_session_id,
    v_pending.current_period_end
  )
  returning id into v_company_id;

  insert into public.company_users (company_id, user_id, name, email, role, active)
  values (v_company_id, v_user_id, v_owner_name, v_user_email, 'owner', true);

  update public.stripe_pending_subscriptions
  set
    claimed_company_id = v_company_id,
    claimed_user_id = v_user_id,
    claimed_at = now(),
    updated_at = now()
  where id = v_pending.id;

  return v_company_id;
end;
$$;

revoke execute on function public.create_company_for_current_user(text, text, text) from public, anon;
grant execute on function public.create_company_for_current_user(text, text, text) to authenticated;
revoke execute on function public.create_company_for_current_user(text, text, text, text) from public, anon;
grant execute on function public.create_company_for_current_user(text, text, text, text) to authenticated;
revoke execute on function public.claim_pending_paid_subscription(text, text, text) from public, anon;
grant execute on function public.claim_pending_paid_subscription(text, text, text) to authenticated;
