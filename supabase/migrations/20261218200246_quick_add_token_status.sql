-- When the quick-add key was made and when a request last used it, so the Shortcut setup page can say
-- "Connected · last used 2 min ago" without anything recoverable about the key itself. Keys made before
-- this migration have no created time. user_secrets stays server-only (anon/authenticated revoked).
alter table public.user_secrets add column quick_add_token_created_at timestamptz;
alter table public.user_secrets add column quick_add_token_last_used_at timestamptz;
grant select, insert, update, delete on public.user_secrets to service_role;
