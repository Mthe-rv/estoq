alter table public.companies
  add column if not exists document_type text check (document_type in ('cpf', 'cnpj')),
  add column if not exists document text;

create index if not exists idx_companies_document
on public.companies (document_type, document)
where document is not null and btrim(document) <> '';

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
set search_path = public
as $$
begin
  return public.create_company_for_current_user(company_name, owner_name, owner_email, selected_plan, null, null);
end;
$$;

create or replace function public.create_company_for_current_user(
  company_name text,
  owner_name text,
  owner_email text,
  selected_plan text,
  company_document_type text,
  company_document text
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
  v_document text := nullif(trim(company_document), '');
  v_document_digits text := regexp_replace(coalesce(company_document, ''), '\D', '', 'g');
  v_document_type text := case
    when company_document_type in ('cpf', 'cnpj') then company_document_type
    when length(regexp_replace(coalesce(company_document, ''), '\D', '', 'g')) = 11 then 'cpf'
    when length(regexp_replace(coalesce(company_document, ''), '\D', '', 'g')) = 14 then 'cnpj'
    else null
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

  if v_document is not null then
    if v_document_type = 'cpf' and length(v_document_digits) <> 11 then
      raise exception 'CPF invalido.';
    end if;

    if v_document_type = 'cnpj' and length(v_document_digits) <> 14 then
      raise exception 'CNPJ invalido.';
    end if;

    if v_document_type is null then
      raise exception 'Tipo de documento invalido.';
    end if;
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
    if v_document is not null then
      update public.companies
      set
        document_type = coalesce(document_type, v_document_type),
        document = coalesce(document, v_document),
        updated_at = now()
      where id = existing_company_id;
    end if;

    perform private.attach_pending_stripe_subscription(existing_company_id, v_user_id, v_owner_email, v_selected_plan);
    return existing_company_id;
  end if;

  insert into public.companies (name, owner_name, plan, subscription_status, trial_ends_at, document_type, document)
  values (v_company_name, v_owner_name, v_selected_plan, 'trial', now() + interval '15 days', v_document_type, v_document)
  returning id into new_company_id;

  insert into public.company_users (company_id, user_id, name, email, role, active)
  values (new_company_id, v_user_id, v_owner_name, v_owner_email, 'owner', true);

  perform private.attach_pending_stripe_subscription(new_company_id, v_user_id, v_owner_email, v_selected_plan);

  return new_company_id;
end;
$$;

revoke execute on function public.create_company_for_current_user(text, text, text) from public, anon;
grant execute on function public.create_company_for_current_user(text, text, text) to authenticated;
revoke execute on function public.create_company_for_current_user(text, text, text, text) from public, anon;
grant execute on function public.create_company_for_current_user(text, text, text, text) to authenticated;
revoke execute on function public.create_company_for_current_user(text, text, text, text, text, text) from public, anon;
grant execute on function public.create_company_for_current_user(text, text, text, text, text, text) to authenticated;
