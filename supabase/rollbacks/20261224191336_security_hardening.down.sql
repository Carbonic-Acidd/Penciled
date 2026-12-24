alter table public.push_subscriptions drop constraint push_subscriptions_endpoint_check;
update storage.buckets set file_size_limit = null, allowed_mime_types = null where id = 'syllabi';
alter function public.set_updated_at() reset search_path;
