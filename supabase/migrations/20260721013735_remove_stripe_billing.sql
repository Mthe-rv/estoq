-- Remove a integracao Stripe depois da migracao definitiva para Wiven.

drop function if exists public.claim_pending_paid_subscription(text, text, text);
drop function if exists private.attach_pending_stripe_subscription(uuid, uuid, text, text);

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
set search_path = ''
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
  if v_user_id is null then raise exception 'Usuario nao autenticado.'; end if;
  if v_company_name is null then raise exception 'Informe o nome da empresa.'; end if;

  if v_document is not null then
    if v_document_type = 'cpf' and length(v_document_digits) <> 11 then raise exception 'CPF invalido.'; end if;
    if v_document_type = 'cnpj' and length(v_document_digits) <> 14 then raise exception 'CNPJ invalido.'; end if;
    if v_document_type is null then raise exception 'Tipo de documento invalido.'; end if;
  end if;

  perform pg_advisory_xact_lock(hashtext(v_user_id::text));

  select company_id into existing_company_id
  from public.company_users
  where user_id = v_user_id and active = true
  order by created_at desc, id desc
  limit 1;

  if existing_company_id is not null then
    if v_document is not null then
      update public.companies
      set document_type = coalesce(document_type, v_document_type),
          document = coalesce(document, v_document),
          updated_at = now()
      where id = existing_company_id;
    end if;
    return existing_company_id;
  end if;

  insert into public.companies (name, owner_name, plan, subscription_status, trial_ends_at, document_type, document)
  values (v_company_name, v_owner_name, v_selected_plan, 'trial', now() + interval '15 days', v_document_type, v_document)
  returning id into new_company_id;

  insert into public.company_users (company_id, user_id, name, email, role, active)
  values (new_company_id, v_user_id, v_owner_name, v_owner_email, 'owner', true);

  return new_company_id;
end;
$$;

create or replace function public.create_company_for_owner(company_name text, owner_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_user_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_company_id uuid;
  v_owner_name text := nullif(trim(owner_name), '');
  v_company_name text := trim(company_name);
  v_source_company record;
begin
  if v_user_id is null then raise exception 'Usuario nao autenticado.'; end if;
  if nullif(v_company_name, '') is null then raise exception 'Informe o nome da empresa.'; end if;

  select c.plan, c.subscription_status, c.trial_ends_at, c.created_at
  into v_source_company
  from public.company_users cu
  join public.companies c on c.id = cu.company_id
  where cu.user_id = v_user_id
    and cu.role = 'owner'
    and cu.active = true
    and ((c.plan = 'premium' and c.subscription_status = 'active')
      or (c.subscription_status = 'trial' and coalesce(c.trial_ends_at, c.created_at + interval '15 days') > now()))
  order by case when c.subscription_status = 'active' then 0 else 1 end, c.created_at asc
  limit 1;

  if not found then
    raise exception 'Criar varias empresas esta disponivel apenas no teste ativo ou na assinatura Premium ativa.';
  end if;

  select c.id into v_company_id
  from public.company_users cu
  join public.companies c on c.id = cu.company_id
  where cu.user_id = v_user_id and cu.role = 'owner' and cu.active = true
    and lower(trim(c.name)) = lower(v_company_name)
  order by c.created_at asc
  limit 1;

  if v_company_id is not null then return v_company_id; end if;

  insert into public.companies (name, owner_name, plan, subscription_status, trial_ends_at, payment_provider)
  values (
    v_company_name,
    coalesce(v_owner_name, v_user_email, 'Proprietario'),
    coalesce(v_source_company.plan, 'premium'),
    coalesce(v_source_company.subscription_status, 'trial'),
    coalesce(v_source_company.trial_ends_at, v_source_company.created_at + interval '15 days'),
    case when v_source_company.subscription_status = 'active' then 'wiven' else null end
  )
  returning id into v_company_id;

  insert into public.company_users (company_id, user_id, name, email, role, active)
  values (v_company_id, v_user_id, coalesce(v_owner_name, v_user_email, 'Proprietario'), v_user_email, 'owner', true);

  return v_company_id;
end;
$$;

create or replace function private.prevent_direct_billing_column_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  request_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
begin
  if tg_op <> 'UPDATE' then return new; end if;
  if request_role = 'service_role' or current_user = 'postgres' then return new; end if;

  if old.plan is distinct from new.plan
    or old.subscription_status is distinct from new.subscription_status
    or old.trial_ends_at is distinct from new.trial_ends_at
    or old.demo_access is distinct from new.demo_access
    or old.payment_provider is distinct from new.payment_provider
    or old.wiven_offer_code is distinct from new.wiven_offer_code
    or old.wiven_subscription_id is distinct from new.wiven_subscription_id
    or old.wiven_subscription_status is distinct from new.wiven_subscription_status
    or old.wiven_checkout_session_id is distinct from new.wiven_checkout_session_id
    or old.wiven_transaction_id is distinct from new.wiven_transaction_id
    or old.wiven_subscription_started_at is distinct from new.wiven_subscription_started_at
  then
    raise exception 'Campos de assinatura so podem ser alterados pelo backend de cobranca.';
  end if;
  return new;
end;
$$;

drop table if exists public.billing_events;
drop table if exists public.stripe_pending_subscriptions;

alter table public.companies
  drop column if exists stripe_customer_id,
  drop column if exists stripe_subscription_id,
  drop column if exists stripe_price_id,
  drop column if exists stripe_checkout_session_id,
  drop column if exists stripe_current_period_end,
  drop column if exists stripe_cancel_at_period_end,
  drop column if exists stripe_cancel_at,
  drop column if exists stripe_canceled_at;
