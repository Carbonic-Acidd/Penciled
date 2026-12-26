drop policy own_data_changes on realtime.messages;
drop function public.tell_owner_of_delete() cascade;
alter publication supabase_realtime set (publish = 'insert, update, delete, truncate');
