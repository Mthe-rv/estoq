alter table public.products
  add column if not exists barcode text;

do $$
begin
  if not exists (
    select 1
    from pg_indexes
    where schemaname = 'public'
      and tablename = 'products'
      and indexname = 'products_company_barcode_unique_idx'
  ) then
    if exists (
      select 1
      from public.products
      where nullif(btrim(barcode), '') is not null
      group by company_id, btrim(barcode)
      having count(*) > 1
    ) then
      raise notice 'Indice unico de barcode nao criado porque existem codigos duplicados em alguma empresa.';
    else
      execute $sql$create unique index products_company_barcode_unique_idx on public.products (company_id, barcode) where barcode is not null and btrim(barcode) <> ''$sql$;
    end if;
  end if;
end
$$;
