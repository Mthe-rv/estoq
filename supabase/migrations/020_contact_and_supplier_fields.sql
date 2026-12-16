alter table public.customers
  add column if not exists email text,
  add column if not exists address text,
  add column if not exists zip_code text;

alter table public.suppliers
  add column if not exists email text,
  add column if not exists address text;

alter table public.products
  add column if not exists supplier_id uuid references public.suppliers(id) on delete set null;

create index if not exists products_company_supplier_idx on public.products(company_id, supplier_id);
