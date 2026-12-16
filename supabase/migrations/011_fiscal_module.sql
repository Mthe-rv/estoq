create table if not exists public.fiscal_settings (
  company_id uuid primary key references public.companies(id) on delete cascade,
  legal_name text,
  trade_name text,
  cnpj text,
  state_registration text,
  municipal_registration text,
  tax_regime text not null default 'simples' check (tax_regime in ('mei', 'simples', 'lucro_presumido', 'lucro_real')),
  address text,
  number text,
  district text,
  city text,
  state text,
  zip_code text,
  ibge_code text,
  environment text not null default 'homologacao' check (environment in ('homologacao', 'producao')),
  certificate_status text not null default 'nao_configurado' check (certificate_status in ('nao_configurado', 'configurado', 'vencido')),
  certificate_expires_at date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.fiscal_invoices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  sale_id uuid references public.sales(id) on delete set null,
  customer_id uuid references public.customers(id) on delete set null,
  model text not null default 'nfce' check (model in ('nfce', 'nfe')),
  series text not null default '1',
  number integer,
  access_key text,
  environment text not null default 'homologacao' check (environment in ('homologacao', 'producao')),
  status text not null default 'rascunho' check (status in ('rascunho', 'pronta', 'emitida', 'cancelada', 'erro')),
  total numeric(12,2) not null default 0,
  xml_url text,
  pdf_url text,
  notes text,
  error_message text,
  created_by uuid references auth.users(id) on delete set null,
  issued_at timestamptz,
  canceled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(company_id, sale_id, model)
);

create index if not exists idx_fiscal_invoices_company_created
  on public.fiscal_invoices(company_id, created_at desc);

alter table public.fiscal_settings enable row level security;
alter table public.fiscal_invoices enable row level security;

drop policy if exists "managers can manage fiscal settings" on public.fiscal_settings;
create policy "managers can manage fiscal settings"
on public.fiscal_settings for all
to authenticated
using (private.is_manager_or_owner(company_id))
with check (private.is_manager_or_owner(company_id));

drop policy if exists "managers can manage fiscal invoices" on public.fiscal_invoices;
create policy "managers can manage fiscal invoices"
on public.fiscal_invoices for all
to authenticated
using (private.is_manager_or_owner(company_id))
with check (private.is_manager_or_owner(company_id));

create or replace function public.create_fiscal_invoice_from_sale(
  p_sale_id uuid,
  p_model text default 'nfce',
  p_notes text default null
)
returns table (
  invoice_id uuid,
  invoice_status text,
  invoice_total numeric
)
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_user_id uuid := auth.uid();
  v_sale public.sales%rowtype;
  v_environment text := 'homologacao';
  v_invoice public.fiscal_invoices%rowtype;
begin
  if v_user_id is null then
    raise exception 'Usuario nao autenticado.';
  end if;

  if p_model not in ('nfce', 'nfe') then
    raise exception 'Modelo de nota invalido.';
  end if;

  select *
  into v_sale
  from public.sales
  where id = p_sale_id;

  if not found then
    raise exception 'Venda nao encontrada.';
  end if;

  if v_sale.status in ('canceled', 'refunded') then
    raise exception 'Nao e possivel gerar nota para venda cancelada ou estornada.';
  end if;

  if not private.is_manager_or_owner(v_sale.company_id) then
    raise exception 'Sem permissao para gerar nota fiscal.';
  end if;

  select coalesce(environment, 'homologacao')
  into v_environment
  from public.fiscal_settings
  where company_id = v_sale.company_id;

  insert into public.fiscal_invoices (
    company_id,
    sale_id,
    customer_id,
    model,
    environment,
    status,
    total,
    notes,
    created_by
  )
  values (
    v_sale.company_id,
    v_sale.id,
    v_sale.customer_id,
    p_model,
    coalesce(v_environment, 'homologacao'),
    'rascunho',
    v_sale.total,
    p_notes,
    v_user_id
  )
  on conflict (company_id, sale_id, model)
  do update set
    notes = excluded.notes,
    updated_at = now()
  returning * into v_invoice;

  return query
  select v_invoice.id, v_invoice.status, v_invoice.total;
end;
$$;

create or replace function public.update_fiscal_invoice_status(
  p_invoice_id uuid,
  p_status text,
  p_access_key text default null,
  p_xml_url text default null,
  p_pdf_url text default null,
  p_error_message text default null
)
returns boolean
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_invoice public.fiscal_invoices%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Usuario nao autenticado.';
  end if;

  if p_status not in ('rascunho', 'pronta', 'emitida', 'cancelada', 'erro') then
    raise exception 'Status fiscal invalido.';
  end if;

  select *
  into v_invoice
  from public.fiscal_invoices
  where id = p_invoice_id;

  if not found then
    raise exception 'Nota fiscal nao encontrada.';
  end if;

  if not private.is_manager_or_owner(v_invoice.company_id) then
    raise exception 'Sem permissao para alterar nota fiscal.';
  end if;

  update public.fiscal_invoices
  set
    status = p_status,
    access_key = coalesce(p_access_key, access_key),
    xml_url = coalesce(p_xml_url, xml_url),
    pdf_url = coalesce(p_pdf_url, pdf_url),
    error_message = p_error_message,
    issued_at = case when p_status = 'emitida' then coalesce(issued_at, now()) else issued_at end,
    canceled_at = case when p_status = 'cancelada' then coalesce(canceled_at, now()) else canceled_at end,
    updated_at = now()
  where id = p_invoice_id;

  return true;
end;
$$;

revoke all on function public.create_fiscal_invoice_from_sale(uuid, text, text) from public;
revoke all on function public.create_fiscal_invoice_from_sale(uuid, text, text) from anon;
grant execute on function public.create_fiscal_invoice_from_sale(uuid, text, text) to authenticated;

revoke all on function public.update_fiscal_invoice_status(uuid, text, text, text, text, text) from public;
revoke all on function public.update_fiscal_invoice_status(uuid, text, text, text, text, text) from anon;
grant execute on function public.update_fiscal_invoice_status(uuid, text, text, text, text, text) to authenticated;
