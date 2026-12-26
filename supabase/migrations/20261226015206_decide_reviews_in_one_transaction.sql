-- Approving or undoing an Inbox item changes the item and the calendar together, so a server that stops partway leaves
-- neither half done. Both run as the signed-in user, under RLS. `new_payload` carries `undo`, what taking it back needs.
create function public.approve_review_item(item_id uuid, new_payload jsonb, change jsonb) returns boolean
language plpgsql set search_path = '' as $$
declare item public.review_items;
begin
  update public.review_items set status = 'approved', decided_at = now(), payload = new_payload
    where id = item_id and user_id = (select auth.uid()) and status = 'pending' returning * into item;
  if not found then return false; end if;

  case item.kind
    when 'coursework_new' then
      insert into public.coursework (id, user_id, class_id, kind, title, due_at, duration_minutes, details, source,
          is_completed, completed_at, canvas_assignment_id, canvas_url, canvas_fingerprint)
        select n.id, item.user_id, n.class_id, n.kind, n.title, n.due_at, n.duration_minutes, n.details, item.source,
          n.is_completed, n.completed_at, n.canvas_assignment_id, n.canvas_url, n.canvas_fingerprint
        from jsonb_populate_record(null::public.coursework, change) n;
    when 'coursework_change' then
      perform public.change_coursework(item.coursework_id, change);
    when 'office_hours' then
      insert into public.class_patterns (id, user_id, class_id, kind, weekdays, start_time, end_time, location)
        select n.id, item.user_id, item.class_id, 'office_hours', n.weekdays, n.start_time, n.end_time, n.location
        from jsonb_populate_record(null::public.class_patterns, change) n;
    when 'teacher_contact' then
      perform public.change_teacher(item.class_id, change);
  end case;
  return true;
end $$;

create function public.undo_review_item(item_id uuid, was text) returns boolean
language plpgsql set search_path = '' as $$
declare
  item public.review_items;
  undo jsonb;
begin
  select * into item from public.review_items
    where id = item_id and user_id = (select auth.uid()) and status = was and status <> 'pending' for update;
  if not found then return false; end if;
  undo := item.payload -> 'undo';
  update public.review_items set status = 'pending', decided_at = null, payload = payload - 'undo' where id = item.id;
  if item.status = 'rejected' then return true; end if;
  if undo is null then raise exception 'This item was approved before undo existed'; end if;

  case item.kind
    when 'coursework_new' then
      delete from public.coursework where id = (undo ->> 'coursework_id')::uuid and user_id = item.user_id;
    when 'coursework_change' then
      perform public.change_coursework(item.coursework_id, undo);
    when 'office_hours' then
      delete from public.class_patterns where id = (undo ->> 'pattern_id')::uuid and user_id = item.user_id;
    when 'teacher_contact' then
      perform public.change_teacher(item.class_id, undo);
  end case;
  return true;
end $$;

create function public.change_coursework(work_id uuid, change jsonb) returns void
language sql set search_path = '' as $$
  select 1 from public.coursework where id = work_id and user_id = (select auth.uid()) for update;
  update public.coursework w set title = n.title, due_at = n.due_at, duration_minutes = n.duration_minutes, kind = n.kind,
      canvas_url = n.canvas_url, canvas_fingerprint = n.canvas_fingerprint
    from public.coursework old, jsonb_populate_record(old, change) n
    where old.id = work_id and old.user_id = (select auth.uid()) and w.id = old.id;
$$;

create function public.change_teacher(of_class uuid, change jsonb) returns void
language sql set search_path = '' as $$
  select 1 from public.classes where id = of_class and user_id = (select auth.uid()) for update;
  update public.classes c set teacher = n.teacher, teacher_email = n.teacher_email, teacher_phone = n.teacher_phone
    from public.classes old, jsonb_populate_record(old, change) n
    where old.id = of_class and old.user_id = (select auth.uid()) and c.id = old.id;
$$;

revoke all on function public.approve_review_item(uuid, jsonb, jsonb), public.undo_review_item(uuid, text),
  public.change_coursework(uuid, jsonb), public.change_teacher(uuid, jsonb) from public, anon, service_role;
grant execute on function public.approve_review_item(uuid, jsonb, jsonb), public.undo_review_item(uuid, text),
  public.change_coursework(uuid, jsonb), public.change_teacher(uuid, jsonb) to authenticated;
