create index if not exists idx_wiven_pending_claimed_company_id
on public.wiven_pending_subscriptions(claimed_company_id)
where claimed_company_id is not null;
