create or replace function private.generate_company_login_code(p_company_name text, p_seed text default null)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_base text;
  v_candidate text;
  v_suffix text;
  v_parts text[];
  v_part_count integer;
  v_attempt integer := 0;
begin
  v_base := lower(coalesce(p_company_name, ''));
  v_base := regexp_replace(v_base, '[^a-z0-9]+', '-', 'g');
  v_base := trim(both '-' from v_base);
  v_parts := regexp_split_to_array(coalesce(nullif(v_base, ''), 'empresa'), '-');
  v_part_count := coalesce(array_length(v_parts, 1), 0);

  if v_part_count >= 2 then
    v_base := v_parts[v_part_count - 1] || '-' || v_parts[v_part_count];
  else
    v_base := coalesce(nullif(v_base, ''), 'empresa');
  end if;

  v_base := left(v_base, 18);

  loop
    v_suffix := lpad((abs(hashtext(coalesce(p_seed, '') || ':' || clock_timestamp()::text || ':' || v_attempt::text)) % 10000)::text, 4, '0');
    v_candidate := v_base || '-' || v_suffix;

    exit when not exists (
      select 1
      from public.companies
      where company_code = v_candidate
    );

    v_attempt := v_attempt + 1;
  end loop;

  return v_candidate;
end;
$$;

create or replace function private.set_readable_company_login_code()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
begin
  if new.company_code is null
    or btrim(new.company_code) = ''
    or new.company_code ~ '^emp[0-9a-f]{8}$'
  then
    new.company_code := private.generate_company_login_code(new.name, new.id::text);
  end if;

  return new;
end;
$$;

drop trigger if exists set_readable_company_login_code_before_insert on public.companies;
create trigger set_readable_company_login_code_before_insert
before insert on public.companies
for each row
execute function private.set_readable_company_login_code();
