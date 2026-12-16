-- Hosted projects with "auto-expose new tables" off give service_role no data privileges,
-- so server code (cron, quick-add token, ICS feed, Canvas, review) couldn't read or write.
grant select, insert, update, delete on all tables in schema public to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;

-- Accounts created before the schema existed never got their rows from handle_new_user.
insert into public.profiles (user_id) select id from auth.users on conflict do nothing;
insert into public.user_secrets (user_id) select id from auth.users on conflict do nothing;
