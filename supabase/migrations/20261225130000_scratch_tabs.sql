create table public.scratch_tabs (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id uuid not null default gen_random_uuid(),
  name text not null default 'Notes' check (char_length(btrim(name)) between 1 and 40),
  color text check (color ~ '^#[0-9a-f]{6}$'),
  body text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create trigger set_updated_at before update on public.scratch_tabs
  for each row execute function public.set_updated_at();

alter table public.scratch_tabs enable row level security;
create policy own_rows on public.scratch_tabs for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.scratch_tabs from anon;
grant select, insert, update, delete on public.scratch_tabs to authenticated, service_role;
