-- One row per quick-add sentence that wrote something: what it did and how to take it back. A push links to its
-- row so a sentence sent from the Shortcut or a laptop can be undone in the app, and a request id the app sends
-- with each sentence makes a retry after a dropped connection answer with the first result instead of running again.
-- Undo is offered for a day; rows are kept a week, so a sentence that waited offline that long still isn't run twice,
-- and the server clears older ones on the user's next quick add and in the daily cron. started_at marks when a
-- claimed sentence began writing: a retry never runs one again after that, since its first run may have written.
-- undone_at marks a batch taken back, so a second device or a second tap can't apply its undo list again.
create table public.quick_add_batches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  request_id uuid,
  result jsonb,
  started_at timestamptz,
  undone_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, request_id)
);
create index quick_add_batches_user_created on public.quick_add_batches (user_id, created_at);

alter table public.quick_add_batches enable row level security;
create policy own_rows on public.quick_add_batches for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.quick_add_batches to authenticated;
grant select, insert, update, delete on public.quick_add_batches to service_role;
