-- A weekly event repeats at a wall-clock time on given weekdays, so it needs the timezone those were chosen in. Without
-- it, a student who changes timezone sees Tuesday 10pm in New York on the wrong day in London, or not at all.
-- repeat_until, weekdays and occurrence_completions.occurrence_date are all days in this timezone.
alter table public.events add column timezone text;

-- updated_at must not move: undoing a quick add skips rows changed since.
alter table public.events disable trigger set_updated_at;
update public.events e set timezone = p.timezone from public.profiles p where p.user_id = e.user_id;
alter table public.events enable trigger set_updated_at;

create function public.set_event_timezone() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.timezone is null then
    select p.timezone into new.timezone from public.profiles p where p.user_id = new.user_id;
  end if;
  return new;
end $$;
create trigger set_event_timezone before insert on public.events
  for each row execute function public.set_event_timezone();

-- Editing the times of an event in a new timezone moves its days there, and the days marked done go with them. They all
-- move by the same number of days as its weekdays do, whichever dates the two timezones change their clocks on.
create function public.move_event_completions() returns trigger language plpgsql set search_path = '' as $$
declare
  days int := (old.starts_at at time zone new.timezone)::date - (old.starts_at at time zone old.timezone)::date;
  marks public.occurrence_completions[];
begin
  with gone as (delete from public.occurrence_completions where event_id = new.id returning *)
    select array_agg(gone) into marks from gone;
  insert into public.occurrence_completions (id, user_id, event_id, occurrence_date, created_at)
    select m.id, m.user_id, m.event_id, m.occurrence_date + days, m.created_at from unnest(marks) m;
  return null;
end $$;
create trigger move_event_completions after update of timezone on public.events
  for each row when (old.repeat = 'weekly' and old.timezone <> new.timezone) execute function public.move_event_completions();
