-- Class completion per meeting, not per date: a class that meets twice a day completes one meeting at a time.
-- A class completion now names the meeting by its local start time (wall clock, like class_patterns.start_time,
-- so it survives a timezone change). Weekly events meet once a day and keep a null time.
alter table public.occurrence_completions
  add column occurrence_time time,
  drop constraint occurrence_completions_class_id_event_id_occurrence_date_key;

-- Existing class rows meant "every meeting that day": one row per meeting that day, then drop the old row.
-- Rows that match no meeting never showed and go away.
insert into public.occurrence_completions (user_id, class_id, occurrence_date, occurrence_time, created_at)
select distinct oc.user_id, oc.class_id, oc.occurrence_date, p.start_time, oc.created_at
from public.occurrence_completions oc
join public.class_patterns p
  on p.class_id = oc.class_id and p.kind = 'meeting' and extract(dow from oc.occurrence_date)::int = any (p.weekdays)
where oc.class_id is not null and oc.occurrence_time is null;
delete from public.occurrence_completions where class_id is not null and occurrence_time is null;

alter table public.occurrence_completions
  add constraint occurrence_completions_time_check check ((class_id is null) = (occurrence_time is null)),
  add constraint occurrence_completions_occurrence_key unique nulls not distinct (class_id, event_id, occurrence_date, occurrence_time);
