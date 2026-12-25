create table public.quick_add_requests (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id uuid not null,
  result jsonb,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.quick_add_requests enable row level security;
create policy own_rows on public.quick_add_requests for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.quick_add_requests from anon;
grant select, insert, update, delete on public.quick_add_requests to authenticated, service_role;
