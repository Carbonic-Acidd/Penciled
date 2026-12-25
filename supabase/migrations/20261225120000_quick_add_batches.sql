-- One row per quick-add sentence that wrote something: what it did and how to take it back. A push links to its
-- row so a sentence sent from the Shortcut or a laptop can be undone in the app. Undo is offered for a day; rows
-- are cleared after a week, on the user's next quick add and in the daily cron. undone_at marks a batch taken back,
-- so a second device or a second tap can't apply its undo list again.
create table public.quick_add_batches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  result jsonb,
  undone_at timestamptz,
  created_at timestamptz not null default now()
);
create index quick_add_batches_user_created on public.quick_add_batches (user_id, created_at);

alter table public.quick_add_batches enable row level security;
create policy own_rows on public.quick_add_batches for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.quick_add_batches from anon;
grant select, insert, update, delete on public.quick_add_batches to authenticated;
grant select, insert, update, delete on public.quick_add_batches to service_role;
