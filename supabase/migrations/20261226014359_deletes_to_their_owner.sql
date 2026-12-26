-- Realtime applies RLS to inserts and updates but sends every delete to every listener, and can't filter them by user.
-- So deletes leave the publication, and each statement that deletes rows tells their owner on a private channel.
alter publication supabase_realtime set (publish = 'insert, update');

create function public.tell_owner_of_delete() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send('{}', 'deleted', 'data-changes:' || owner.user_id, true)
  from (select distinct user_id from gone) owner;
  return null;
end $$;
revoke all on function public.tell_owner_of_delete() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['semesters', 'classes', 'class_patterns', 'coursework', 'events', 'occurrence_completions', 'review_items'] loop
    execute format('create trigger tell_owner_of_delete after delete on public.%I referencing old table as gone for each statement execute function public.tell_owner_of_delete()', t);
  end loop;
end $$;

create policy own_data_changes on realtime.messages for select to authenticated
  using (extension = 'broadcast' and (select realtime.topic()) = 'data-changes:' || (select auth.uid()));
