alter table public.scratch_tabs add column position double precision;
grant select, insert, update, delete on public.scratch_tabs to authenticated, service_role;
