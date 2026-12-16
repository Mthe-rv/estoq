alter table public.companies
  add column if not exists theme text not null default 'light' check (theme in ('light', 'dark')),
  add column if not exists cancellation_password text not null default '1234';
