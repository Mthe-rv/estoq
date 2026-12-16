create table if not exists public.plan_feedback (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  plan text not null check (plan in ('starter', 'professional', 'premium')),
  rating int check (rating between 1 and 5),
  liked text,
  improvement text,
  suggestion text,
  created_at timestamptz not null default now()
);

create index if not exists idx_plan_feedback_company_created
on public.plan_feedback(company_id, created_at desc);

alter table public.plan_feedback enable row level security;

drop policy if exists "members can create plan feedback" on public.plan_feedback;
create policy "members can create plan feedback"
on public.plan_feedback
for insert
to authenticated
with check (
  user_id = auth.uid()
  and private.is_company_member(company_id)
);

drop policy if exists "owners can view plan feedback" on public.plan_feedback;
create policy "owners can view plan feedback"
on public.plan_feedback
for select
to authenticated
using (private.is_company_owner(company_id));

grant select, insert on public.plan_feedback to authenticated;
