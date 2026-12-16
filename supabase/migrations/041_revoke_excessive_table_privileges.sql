revoke truncate, trigger, references on all tables in schema public from anon;
revoke truncate, trigger, references on all tables in schema public from authenticated;

revoke all on public.billing_events from anon;
revoke insert, update, delete, truncate, trigger, references on public.billing_events from authenticated;
grant select on public.billing_events to authenticated;

revoke all on public.stripe_pending_subscriptions from anon;
revoke all on public.stripe_pending_subscriptions from authenticated;
