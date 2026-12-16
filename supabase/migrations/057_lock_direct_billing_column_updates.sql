-- ESTOQ - Bloqueia alteracao direta de colunas de assinatura/cobranca por usuarios.
-- Essas colunas so devem mudar por service role, webhook Stripe ou funcoes internas controladas.

create or replace function private.prevent_direct_billing_column_update()
returns trigger
language plpgsql
security invoker
set search_path = public, private
as $$
declare
  request_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
begin
  if tg_op <> 'UPDATE' then
    return new;
  end if;

  if request_role = 'service_role' or current_user = 'postgres' then
    return new;
  end if;

  if old.plan is distinct from new.plan
    or old.subscription_status is distinct from new.subscription_status
    or old.trial_ends_at is distinct from new.trial_ends_at
    or old.stripe_customer_id is distinct from new.stripe_customer_id
    or old.stripe_subscription_id is distinct from new.stripe_subscription_id
    or old.stripe_price_id is distinct from new.stripe_price_id
    or old.stripe_checkout_session_id is distinct from new.stripe_checkout_session_id
    or old.stripe_current_period_end is distinct from new.stripe_current_period_end
    or old.stripe_cancel_at_period_end is distinct from new.stripe_cancel_at_period_end
    or old.stripe_cancel_at is distinct from new.stripe_cancel_at
    or old.stripe_canceled_at is distinct from new.stripe_canceled_at
  then
    raise exception 'Campos de assinatura so podem ser alterados pelo backend de cobranca.';
  end if;

  return new;
end;
$$;

drop trigger if exists prevent_direct_billing_column_update on public.companies;
create trigger prevent_direct_billing_column_update
before update on public.companies
for each row
execute function private.prevent_direct_billing_column_update();
