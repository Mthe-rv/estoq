alter table public.companies
  add column if not exists stripe_cancel_at_period_end boolean not null default false,
  add column if not exists stripe_cancel_at timestamptz,
  add column if not exists stripe_canceled_at timestamptz;
