-- Run after the old code is live again. It reads every event in its owner's current timezone, so move the days there first;
-- move_event_completions takes the days marked done along.
alter table public.events disable trigger set_updated_at;
update public.events e
  set timezone = p.timezone,
      weekdays = array(select (d + m.days + 7) % 7 from unnest(e.weekdays) d order by 1),
      repeat_until = e.repeat_until + m.days
  from public.events o
  join public.profiles p on p.user_id = o.user_id
  cross join lateral (select (o.starts_at at time zone p.timezone)::date - (o.starts_at at time zone o.timezone)::date as days) m
  where o.id = e.id and e.repeat = 'weekly' and e.timezone <> p.timezone;
alter table public.events enable trigger set_updated_at;

drop trigger move_event_completions on public.events;
drop trigger set_event_timezone on public.events;
drop function public.move_event_completions(), public.set_event_timezone();
alter table public.events drop column timezone;
