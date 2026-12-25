alter table public.push_subscriptions add constraint push_subscriptions_endpoint_check
  check (endpoint ~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*(push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com))/') not valid;

update storage.buckets set file_size_limit = 10485760, allowed_mime_types = '{application/pdf}' where id = 'syllabi';

alter function public.set_updated_at() set search_path = '';
