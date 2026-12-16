alter table public.companies
  add column if not exists payment_provider text,
  add column if not exists wiven_offer_code text,
  add column if not exists wiven_subscription_id text,
  add column if not exists wiven_subscription_status text,
  add column if not exists wiven_checkout_session_id text,
  add column if not exists wiven_transaction_id text,
  add column if not exists wiven_subscription_started_at timestamptz;

create index if not exists idx_companies_wiven_subscription_id
on public.companies(wiven_subscription_id)
where wiven_subscription_id is not null;

create index if not exists idx_companies_wiven_transaction_id
on public.companies(wiven_transaction_id)
where wiven_transaction_id is not null;

create table if not exists public.wiven_pending_subscriptions (
  id uuid primary key default gen_random_uuid(),
  customer_email text not null,
  customer_name text,
  offer_code text,
  plan text,
  subscription_id text,
  subscription_status text,
  checkout_session_id text,
  transaction_id text,
  payload jsonb not null default '{}'::jsonb,
  claimed_company_id uuid references public.companies(id) on delete set null,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_wiven_pending_subscription_id
on public.wiven_pending_subscriptions(subscription_id)
where subscription_id is not null;

create unique index if not exists idx_wiven_pending_transaction_id
on public.wiven_pending_subscriptions(transaction_id)
where transaction_id is not null;

create index if not exists idx_wiven_pending_email_claimed
on public.wiven_pending_subscriptions(lower(customer_email), claimed_at, created_at desc);

alter table public.wiven_pending_subscriptions enable row level security;
revoke all on public.wiven_pending_subscriptions from anon;
revoke all on public.wiven_pending_subscriptions from authenticated;

create table if not exists public.wiven_webhook_events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  company_id uuid references public.companies(id) on delete set null,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  processed_at timestamptz not null default now()
);

create index if not exists idx_wiven_webhook_events_company_processed
on public.wiven_webhook_events(company_id, processed_at desc);

alter table public.wiven_webhook_events enable row level security;
revoke all on public.wiven_webhook_events from anon;
revoke all on public.wiven_webhook_events from authenticated;

create or replace function private.attach_pending_wiven_subscription()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pending public.wiven_pending_subscriptions%rowtype;
begin
  if new.role <> 'owner' or not new.active or nullif(trim(new.email), '') is null then
    return new;
  end if;

  select *
  into v_pending
  from public.wiven_pending_subscriptions
  where lower(customer_email) = lower(new.email)
    and claimed_at is null
  order by created_at desc
  limit 1
  for update skip locked;

  if v_pending.id is null then
    return new;
  end if;

  update public.companies
  set
    plan = coalesce(v_pending.plan, plan),
    subscription_status = case
      when v_pending.subscription_status = 'ACTIVE' then 'active'
      when v_pending.subscription_status = 'INACTIVE' then 'past_due'
      when v_pending.subscription_status = 'CANCELED' then 'canceled'
      else subscription_status
    end,
    payment_provider = 'wiven',
    wiven_offer_code = v_pending.offer_code,
    wiven_subscription_id = v_pending.subscription_id,
    wiven_subscription_status = v_pending.subscription_status,
    wiven_checkout_session_id = v_pending.checkout_session_id,
    wiven_transaction_id = v_pending.transaction_id,
    updated_at = now()
  where id = new.company_id;

  update public.wiven_pending_subscriptions
  set claimed_company_id = new.company_id,
      claimed_at = now(),
      updated_at = now()
  where id = v_pending.id;

  return new;
end;
$$;

revoke all on function private.attach_pending_wiven_subscription() from public;
revoke all on function private.attach_pending_wiven_subscription() from anon;
revoke all on function private.attach_pending_wiven_subscription() from authenticated;

drop trigger if exists attach_pending_wiven_subscription_on_owner on public.company_users;
create trigger attach_pending_wiven_subscription_on_owner
after insert or update of email, role, active on public.company_users
for each row
execute function private.attach_pending_wiven_subscription();
