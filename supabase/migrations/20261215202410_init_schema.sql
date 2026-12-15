-- StayAhead initial schema. Every user-owned table has user_id and RLS scoped to auth.uid().
-- Child tables use composite foreign keys (parent_id, user_id) so a row can never point at another user's row.

create function public.set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- Profiles: per-user settings and the scratch pad.
create table public.profiles (
  user_id uuid primary key references auth.users on delete cascade,
  timezone text not null default 'America/New_York',
  canvas_base_url text not null default 'https://northeastern.instructure.com',
  hidden_types text[] not null default '{}',
  scratch_pad text not null default '',
  last_canvas_sync_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Secrets: server-only (RLS on, no policies, no grants). Tokens are stored as sha256 hashes.
create table public.user_secrets (
  user_id uuid primary key references auth.users on delete cascade,
  canvas_token_encrypted text,
  quick_add_token_hash text unique,
  ics_token_hash text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.semesters (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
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
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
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

-- Weekly patterns: class meetings and office hours. Local wall-clock times, expanded in the user's timezone.
create table public.class_patterns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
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
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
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

-- Events: one-off (multi-day = duration over 24h) or weekly on chosen weekdays.
create table public.events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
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
  unique (id, user_id),
  check (repeat = 'once' or cardinality(weekdays) > 0)
);

-- Per-date completion for recurring items (class meetings, weekly events).
create table public.occurrence_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  class_id uuid,
  event_id uuid,
  occurrence_date date not null,
  created_at timestamptz not null default now(),
  foreign key (class_id, user_id) references public.classes (id, user_id) on delete cascade,
  foreign key (event_id, user_id) references public.events (id, user_id) on delete cascade,
  check (num_nonnulls(class_id, event_id) = 1),
  unique nulls not distinct (class_id, event_id, occurrence_date)
);

create table public.saved_colors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  hex text not null check (hex ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now()
);

-- Canvas courses, matched once to a class.
create table public.canvas_courses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  canvas_course_id bigint not null,
  name text not null,
  class_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, canvas_course_id),
  foreign key (class_id, user_id) references public.classes (id, user_id) on delete set null (class_id)
);

-- Review list: Canvas and syllabus results waiting for approval.
create table public.review_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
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
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  unique (user_id, endpoint)
);

-- Indexes for the common per-user range queries.
create index on public.classes (user_id);
create index on public.class_patterns (user_id, class_id);
create index on public.coursework (user_id, due_at);
create index on public.events (user_id, starts_at);
create index on public.occurrence_completions (user_id);
create index on public.review_items (user_id, status);
create index on public.review_items (user_id, external_key);
create index on public.saved_colors (user_id);
create index on public.semesters (user_id);
create index on public.push_subscriptions (user_id);

-- updated_at triggers
do $$
declare t text;
begin
  foreach t in array array['profiles', 'user_secrets', 'semesters', 'classes', 'class_patterns', 'coursework', 'events', 'canvas_courses', 'review_items'] loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
end $$;

-- RLS: every user-owned table is scoped to the signed-in user.
do $$
declare t text;
begin
  foreach t in array array['profiles', 'semesters', 'classes', 'class_patterns', 'coursework', 'events', 'occurrence_completions', 'saved_colors', 'canvas_courses', 'review_items', 'push_subscriptions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy own_rows on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

alter table public.user_secrets enable row level security;
revoke all on public.user_secrets from anon, authenticated;

-- New users get a profile and a secrets row.
create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id) values (new.id);
  insert into public.user_secrets (user_id) values (new.id);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Syllabus storage: private bucket, one folder per user (<user_id>/<class_id>/<file>).
insert into storage.buckets (id, name, public) values ('syllabi', 'syllabi', false);

create policy syllabi_own_folder on storage.objects for all to authenticated
  using (bucket_id = 'syllabi' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'syllabi' and (storage.foldername(name))[1] = (select auth.uid())::text);
