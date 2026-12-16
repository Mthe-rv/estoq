alter table public.companies
  add column if not exists company_code text;

update public.companies
set company_code = lower(substr(regexp_replace(name, '[^a-zA-Z0-9]+', '', 'g'), 1, 6)) || substr(md5(id::text), 1, 4)
where company_code is null or company_code = '';

alter table public.companies
  alter column company_code set not null;

alter table public.companies
  alter column company_code set default ('emp' || substr(md5(random()::text || clock_timestamp()::text), 1, 8));

create unique index if not exists companies_company_code_key
on public.companies (company_code);

alter table public.company_users
  add column if not exists username text,
  add column if not exists login_type text not null default 'email',
  add column if not exists internal_email text;

update public.company_users
set
  login_type = case when email like '%@users.estoqq.com.br' then 'internal' else 'email' end,
  internal_email = case when email like '%@users.estoqq.com.br' then email else internal_email end
where login_type is null or login_type = '';

create unique index if not exists company_users_company_username_key
on public.company_users (company_id, lower(username))
where username is not null;

create unique index if not exists company_users_company_username_exact_key
on public.company_users (company_id, username)
where username is not null;

create unique index if not exists company_users_internal_email_key
on public.company_users (lower(internal_email))
where internal_email is not null;
