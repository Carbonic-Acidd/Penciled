drop trigger move_event_completions on public.events;
drop trigger set_event_timezone on public.events;
drop function public.move_event_completions(), public.set_event_timezone();
alter table public.events drop column timezone;
