create schema app;
grant usage on schema app, public to penciled_app, penciled_user;

create function app.user_id() returns uuid language sql stable set search_path = '' as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

create function app.set_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;

create function app.check_quota() returns trigger language plpgsql set search_path = '' as $$
declare
  total bigint;
  biggest bigint;
begin
  execute format('select coalesce(sum(octet_length(t::text)), 0), coalesce(max(octet_length(t::text)), 0) from %I.%I t where user_id = app.user_id()', tg_table_schema, tg_table_name)
    into total, biggest;
  if total > 8000000 then
    raise exception 'You have reached the most Penciled can keep. Delete something old, then try again.' using errcode = '22001';
  end if;
  if biggest > (case tg_table_name when 'classes' then 8000 else 250000 end) then
    raise exception 'That is too long to save. Shorten it, then try again.' using errcode = '22001';
  end if;
  return null;
end $$;

create table app.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(btrim(email))),
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table app.sessions (
  token_hash text primary key,
  user_id uuid not null references app.users on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index on app.sessions (user_id);
create index on app.sessions (expires_at);

create table app.attempts (
  key text primary key,
  hits integer not null default 1,
  resets_at timestamptz not null
);
create index on app.attempts (resets_at);

create table public.profiles (
  user_id uuid primary key references app.users on delete cascade,
  timezone text not null default 'America/New_York',
  hidden_types text[] not null default '{}',
  scratch_pad text not null default '',
  last_canvas_sync_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  theme text not null default 'light' check (theme in ('light', 'dark'))
);

create table public.user_secrets (
  user_id uuid primary key references app.users on delete cascade,
  quick_add_token_hash text unique,
  ics_token_hash text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  canvas_feed_url_encrypted text,
  quick_add_token_created_at timestamptz,
  quick_add_token_last_used_at timestamptz
);

create table public.semesters (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default app.user_id() references app.users on delete cascade,
  name text not null,
  start_date date not null,
  end_date date not null,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  check (end_date >= start_date)
);

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default app.user_id() references app.users on delete cascade,
  semester_id uuid not null,
  name text not null,
  teacher text,
  teacher_email text,
  teacher_phone text,
  location text,
  color text not null default '#3b82f6',
  start_date date not null,
  end_date date not null,
  syllabus_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (semester_id, user_id) references public.semesters (id, user_id) on delete cascade,
  check (end_date >= start_date)
);

create table public.class_patterns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default app.user_id() references app.users on delete cascade,
  class_id uuid not null,
  kind text not null default 'meeting' check (kind in ('meeting', 'office_hours')),
  weekdays smallint[] not null check (cardinality(weekdays) > 0 and weekdays <@ '{0,1,2,3,4,5,6}'),
  start_time time not null,
  end_time time not null,
  location text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (class_id, user_id) references public.classes (id, user_id) on delete cascade,
  check (end_time > start_time)
);

create table public.coursework (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default app.user_id() references app.users on delete cascade,
  class_id uuid not null,
  kind text not null check (kind in ('assignment', 'quiz', 'exam', 'project')),
  title text not null,
  due_at timestamptz not null,
  duration_minutes integer check (duration_minutes > 0),
  details text,
  progress smallint check (progress between 0 and 100),
  is_completed boolean not null default false,
  completed_at timestamptz,
  source text not null default 'manual' check (source in ('manual', 'quick_add', 'canvas', 'syllabus')),
  is_edited boolean not null default false,
  canvas_assignment_id bigint,
  canvas_url text,
  canvas_fingerprint text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  unique (user_id, canvas_assignment_id),
  foreign key (class_id, user_id) references public.classes (id, user_id) on delete cascade
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default app.user_id() references app.users on delete cascade,
  title text not null,
  starts_at timestamptz not null,
  duration_minutes integer not null default 60 check (duration_minutes > 0),
  repeat text not null default 'once' check (repeat in ('once', 'weekly')),
  weekdays smallint[] not null default '{}' check (weekdays <@ '{0,1,2,3,4,5,6}'),
  repeat_until date,
  color text,
  location text,
  notes text,
  link text,
  is_completed boolean not null default false,
  completed_at timestamptz,
  source text not null default 'manual' check (source in ('manual', 'quick_add')),
  is_edited boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  timezone text,
  unique (id, user_id),
  check (repeat = 'once' or cardinality(weekdays) > 0)
);

create table public.occurrence_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default app.user_id() references app.users on delete cascade,
  class_id uuid,
  event_id uuid,
  occurrence_date date not null,
  created_at timestamptz not null default now(),
  occurrence_time time,
  foreign key (class_id, user_id) references public.classes (id, user_id) on delete cascade,
  foreign key (event_id, user_id) references public.events (id, user_id) on delete cascade,
  check (num_nonnulls(class_id, event_id) = 1),
  check ((class_id is null) = (occurrence_time is null)),
  unique nulls not distinct (class_id, event_id, occurrence_date, occurrence_time)
);

create table public.saved_colors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default app.user_id() references app.users on delete cascade,
  name text not null,
  hex text not null check (hex ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now()
);
create unique index saved_colors_user_id_name_key on public.saved_colors (user_id, lower(btrim(name)));

create table public.canvas_courses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default app.user_id() references app.users on delete cascade,
  canvas_course_id bigint not null,
  name text not null,
  class_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  is_skipped boolean not null default false,
  unique (user_id, canvas_course_id),
  foreign key (class_id, user_id) references public.classes (id, user_id) on delete set null (class_id)
);

create table public.review_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default app.user_id() references app.users on delete cascade,
  source text not null check (source in ('canvas', 'syllabus')),
  kind text not null check (kind in ('coursework_new', 'coursework_change', 'office_hours', 'teacher_contact')),
  class_id uuid,
  coursework_id uuid,
  external_key text,
  fingerprint text,
  payload jsonb not null,
  previous jsonb,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  is_likely_duplicate boolean not null default false,
  duplicate_of_coursework_id uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (class_id, user_id) references public.classes (id, user_id) on delete cascade,
  foreign key (coursework_id, user_id) references public.coursework (id, user_id) on delete cascade,
  foreign key (duplicate_of_coursework_id, user_id) references public.coursework (id, user_id) on delete set null (duplicate_of_coursework_id)
);

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default app.user_id() references app.users on delete cascade,
  endpoint text not null constraint push_subscriptions_endpoint_check
    check (endpoint ~ '^https://(fcm\.googleapis\.com|jmt17\.google\.com|([a-z0-9-]+\.)*(push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com))/'),
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  unique (user_id, endpoint)
);

create table public.quick_add_requests (
  user_id uuid not null default app.user_id() references app.users on delete cascade,
  id uuid not null,
  result jsonb,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table public.quick_add_batches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default app.user_id() references app.users on delete cascade,
  result jsonb,
  undone_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.scratch_tabs (
  user_id uuid not null default app.user_id() references app.users on delete cascade,
  id uuid not null default gen_random_uuid(),
  name text not null default 'Notes' check (char_length(btrim(name)) between 1 and 40),
  color text check (color ~ '^#[0-9a-f]{6}$'),
  body text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  position double precision,
  primary key (user_id, id)
);

create table app.syllabus_parts (
  user_id uuid not null default app.user_id() references app.users on delete cascade,
  path text not null check (starts_with(path, user_id::text || '/')),
  part smallint not null check (part >= 0 and part < parts),
  parts smallint not null check (parts between 1 and 20),
  bytes bytea not null check (octet_length(bytes) between 1 and 4194304),
  created_at timestamptz not null default now(),
  primary key (user_id, path, part)
);

create index on public.classes (user_id);
create index on public.classes (semester_id);
create index on public.class_patterns (user_id, class_id);
create index on public.class_patterns (class_id);
create index on public.coursework (user_id, due_at);
create index on public.coursework (class_id);
create index on public.events (user_id, starts_at);
create index on public.occurrence_completions (user_id);
create index on public.review_items (user_id, status);
create index on public.review_items (user_id, external_key);
create index on public.semesters (user_id);
create index on public.quick_add_batches (user_id, created_at);

do $$
declare t text;
begin
  foreach t in array array['profiles', 'user_secrets', 'semesters', 'classes', 'class_patterns', 'coursework', 'events', 'canvas_courses', 'review_items', 'scratch_tabs'] loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function app.set_updated_at()', t);
  end loop;

  foreach t in array array['public.profiles', 'public.semesters', 'public.classes', 'public.class_patterns', 'public.coursework', 'public.events', 'public.occurrence_completions',
    'public.saved_colors', 'public.canvas_courses', 'public.review_items', 'public.push_subscriptions', 'public.quick_add_requests', 'public.quick_add_batches', 'public.scratch_tabs', 'app.syllabus_parts'] loop
    execute format('alter table %s enable row level security', t);
    execute format('create policy own_rows on %s for all to penciled_user using (user_id = (select app.user_id())) with check (user_id = (select app.user_id()))', t);
    execute format('grant select, insert, update, delete on %s to penciled_user', t);
  end loop;

  foreach t in array array['profiles', 'semesters', 'classes', 'class_patterns', 'coursework', 'events', 'occurrence_completions',
    'saved_colors', 'canvas_courses', 'review_items', 'push_subscriptions', 'quick_add_requests', 'quick_add_batches', 'scratch_tabs'] loop
    execute format('create trigger within_quota after insert or update on public.%I for each statement execute function app.check_quota()', t);
  end loop;

  foreach t in array array['app.users', 'app.sessions', 'app.attempts', 'public.user_secrets'] loop
    execute format('alter table %s enable row level security', t);
    execute format('create policy server_only on %s for all to penciled_app using (true) with check (true)', t);
  end loop;
end $$;

grant select, insert, update on app.users to penciled_app;
grant select, insert, update, delete on app.sessions, app.attempts to penciled_app;
grant select, insert, update on public.user_secrets to penciled_app;

create function app.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id) values (new.id);
  insert into public.user_secrets (user_id) values (new.id);
  return new;
end $$;
revoke execute on function app.handle_new_user() from public;
create trigger on_user_created after insert on app.users for each row execute function app.handle_new_user();

-- A weekly event repeats at a wall-clock time on given weekdays, so it needs the timezone those were chosen in. Without
-- it, a student who changes timezone sees Tuesday 10pm in New York on the wrong day in London, or not at all.
-- repeat_until, weekdays and occurrence_completions.occurrence_date are all days in this timezone.
create function app.set_event_timezone() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.timezone is null then
    select p.timezone into new.timezone from public.profiles p where p.user_id = new.user_id;
  end if;
  return new;
end $$;
create trigger set_event_timezone before insert on public.events
  for each row execute function app.set_event_timezone();

-- Editing the times of an event in a new timezone moves its days there, and the days marked done go with them. They all
-- move by the same number of days as its weekdays do, whichever dates the two timezones change their clocks on.
create function app.move_event_completions() returns trigger language plpgsql set search_path = '' as $$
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
  for each row when (old.repeat = 'weekly' and old.timezone <> new.timezone) execute function app.move_event_completions();

-- Approving or undoing an Inbox item changes the item and the calendar together, so a server that stops partway leaves
-- neither half done. Both run as the signed-in user, under RLS. `new_payload` carries `undo`, what taking it back needs.
create function app.approve_review_item(item_id uuid, new_payload jsonb, change jsonb) returns boolean
language plpgsql set search_path = '' as $$
declare item public.review_items;
begin
  update public.review_items set status = 'approved', decided_at = now(), payload = new_payload
    where id = item_id and user_id = (select app.user_id()) and status = 'pending' returning * into item;
  if not found then return false; end if;

  case item.kind
    when 'coursework_new' then
      insert into public.coursework (id, user_id, class_id, kind, title, due_at, duration_minutes, details, source,
          is_completed, completed_at, canvas_assignment_id, canvas_url, canvas_fingerprint)
        select n.id, item.user_id, n.class_id, n.kind, n.title, n.due_at, n.duration_minutes, n.details, item.source,
          n.is_completed, n.completed_at, n.canvas_assignment_id, n.canvas_url, n.canvas_fingerprint
        from jsonb_populate_record(null::public.coursework, change) n;
    when 'coursework_change' then
      perform app.change_coursework(item.coursework_id, change);
    when 'office_hours' then
      insert into public.class_patterns (id, user_id, class_id, kind, weekdays, start_time, end_time, location)
        select n.id, item.user_id, item.class_id, 'office_hours', n.weekdays, n.start_time, n.end_time, n.location
        from jsonb_populate_record(null::public.class_patterns, change) n;
    when 'teacher_contact' then
      perform app.change_teacher(item.class_id, change);
  end case;
  return true;
end $$;

create function app.undo_review_item(item_id uuid, was text) returns boolean
language plpgsql set search_path = '' as $$
declare
  item public.review_items;
  undo jsonb;
begin
  select * into item from public.review_items
    where id = item_id and user_id = (select app.user_id()) and status = was and status <> 'pending' for update;
  if not found then return false; end if;
  undo := item.payload -> 'undo';
  update public.review_items set status = 'pending', decided_at = null, payload = payload - 'undo' where id = item.id;
  if item.status = 'rejected' then return true; end if;
  if undo is null then raise exception 'This item was approved before undo existed'; end if;

  case item.kind
    when 'coursework_new' then
      delete from public.coursework where id = (undo ->> 'coursework_id')::uuid and user_id = item.user_id;
    when 'coursework_change' then
      perform app.change_coursework(item.coursework_id, undo);
    when 'office_hours' then
      delete from public.class_patterns where id = (undo ->> 'pattern_id')::uuid and user_id = item.user_id;
    when 'teacher_contact' then
      perform app.change_teacher(item.class_id, undo);
  end case;
  return true;
end $$;

create function app.change_coursework(work_id uuid, change jsonb) returns void
language sql set search_path = '' as $$
  select 1 from public.coursework where id = work_id and user_id = (select app.user_id()) for update;
  update public.coursework w set title = n.title, due_at = n.due_at, duration_minutes = n.duration_minutes, kind = n.kind,
      canvas_url = n.canvas_url, canvas_fingerprint = n.canvas_fingerprint
    from public.coursework old, jsonb_populate_record(old, change) n
    where old.id = work_id and old.user_id = (select app.user_id()) and w.id = old.id;
$$;

create function app.change_teacher(of_class uuid, change jsonb) returns void
language sql set search_path = '' as $$
  select 1 from public.classes where id = of_class and user_id = (select app.user_id()) for update;
  update public.classes c set teacher = n.teacher, teacher_email = n.teacher_email, teacher_phone = n.teacher_phone
    from public.classes old, jsonb_populate_record(old, change) n
    where old.id = of_class and old.user_id = (select app.user_id()) and c.id = old.id;
$$;

revoke execute on function app.approve_review_item(uuid, jsonb, jsonb), app.undo_review_item(uuid, text),
  app.change_coursework(uuid, jsonb), app.change_teacher(uuid, jsonb) from public;
grant execute on function app.approve_review_item(uuid, jsonb, jsonb), app.undo_review_item(uuid, text),
  app.change_coursework(uuid, jsonb), app.change_teacher(uuid, jsonb) to penciled_user;
