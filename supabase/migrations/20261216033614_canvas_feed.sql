-- Canvas now connects through the user's Calendar Feed link (it never expires) instead of a
-- personal access token (30 days at Northeastern). The feed link carries its own host.
alter table public.user_secrets drop column canvas_token_encrypted;
alter table public.user_secrets add column canvas_feed_url_encrypted text;
alter table public.profiles drop column canvas_base_url;
