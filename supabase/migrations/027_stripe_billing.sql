alter table public.companies
  add column if not exists stripe_customer_id text,
  add column if not exists stripe_subscription_id text,
  add column if not exists stripe_price_id text,
  add column if not exists stripe_checkout_session_id text,
  add column if not exists stripe_current_period_end timestamptz;

create unique index if not exists idx_companies_stripe_customer_id
on public.companies(stripe_customer_id)
where stripe_customer_id is not null;

create unique index if not exists idx_companies_stripe_subscription_id
on public.companies(stripe_subscription_id)
where stripe_subscription_id is not null;

create table if not exists public.billing_events (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete set null,
  stripe_event_id text not null unique,
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_billing_events_company_created
on public.billing_events(company_id, created_at desc);

alter table public.billing_events enable row level security;

drop policy if exists "owners can view billing events" on public.billing_events;
create policy "owners can view billing events"
on public.billing_events
for select
to authenticated
using (private.is_company_owner(company_id));

revoke all on public.billing_events from anon;
grant select on public.billing_events to authenticated;
