create index if not exists idx_product_batches_product_id
on public.product_batches(product_id);

create index if not exists idx_stripe_pending_claimed_company_id
on public.stripe_pending_subscriptions(claimed_company_id)
where claimed_company_id is not null;

drop policy if exists stripe_pending_subscriptions_no_direct_access on public.stripe_pending_subscriptions;
create policy stripe_pending_subscriptions_no_direct_access
on public.stripe_pending_subscriptions
for all
to authenticated
using (false)
with check (false);

create or replace function public.claim_pending_company_membership()
returns boolean
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_claimed integer := 0;
begin
  if v_user_id is null or v_email = '' then
    return false;
  end if;

  perform pg_advisory_xact_lock(hashtext(v_email));

  update public.company_users
  set
    user_id = v_user_id,
    updated_at = now()
  where user_id is null
    and active = true
    and lower(email) = v_email;

  get diagnostics v_claimed = row_count;
  return v_claimed > 0;
end;
$$;

revoke all on function public.claim_pending_company_membership() from public;
revoke all on function public.claim_pending_company_membership() from anon;
grant execute on function public.claim_pending_company_membership() to authenticated;
