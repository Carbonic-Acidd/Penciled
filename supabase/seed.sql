-- Local dev seed. Two users (password: password123), copied for the browser tests at the end. Dates are relative to "now" so the calendar always has content.
-- dev@penciled.local   11111111-1111-1111-1111-111111111111
-- other@penciled.local 22222222-2222-2222-2222-222222222222

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
  extensions.crypt('password123', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''
from (values ('11111111-1111-1111-1111-111111111111'::uuid, 'dev@penciled.local'),
             ('22222222-2222-2222-2222-222222222222'::uuid, 'other@penciled.local')) as u(id, email);

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), id, id::text, jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true), 'email', now(), now(), now()
from auth.users where id in ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222');

-- Dev user data -------------------------------------------------------------------------------
insert into public.semesters (id, user_id, name, start_date, end_date) values
  ('a0000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Current semester', current_date - 90, current_date + 45);

insert into public.classes (id, user_id, semester_id, name, teacher, teacher_email, location, color, start_date, end_date) values
  ('c0000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'a0000000-0000-0000-0000-000000000001',
   'CS 3500 Object-Oriented Design', 'Prof. Lerner', 'b.lerner@example.edu', 'West Village H 108', '#2563eb', current_date - 90, current_date + 40),
  ('c0000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'a0000000-0000-0000-0000-000000000001',
   'MATH 2331 Linear Algebra', 'Prof. Kim', null, 'Richards 300', '#16a34a', current_date - 90, current_date + 40),
  ('c0000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'a0000000-0000-0000-0000-000000000001',
   'ENGW 1111 First-Year Writing', null, null, 'Holmes 145', '#db2777', current_date - 90, current_date + 40);

insert into public.class_patterns (user_id, class_id, kind, weekdays, start_time, end_time, location) values
  ('11111111-1111-1111-1111-111111111111', 'c0000000-0000-0000-0000-000000000001', 'meeting', '{1,4}', '11:45', '13:25', null),
  ('11111111-1111-1111-1111-111111111111', 'c0000000-0000-0000-0000-000000000001', 'meeting', '{3}', '14:50', '16:30', 'Snell Library 033 (lab)'),
  ('11111111-1111-1111-1111-111111111111', 'c0000000-0000-0000-0000-000000000001', 'office_hours', '{2}', '14:00', '15:00', 'WVH 308'),
  ('11111111-1111-1111-1111-111111111111', 'c0000000-0000-0000-0000-000000000002', 'meeting', '{1,3,4}', '10:30', '11:35', null),
  ('11111111-1111-1111-1111-111111111111', 'c0000000-0000-0000-0000-000000000003', 'meeting', '{2,5}', '13:35', '15:15', null);

insert into public.coursework (user_id, class_id, kind, title, due_at, duration_minutes, details, progress) values
  ('11111111-1111-1111-1111-111111111111', 'c0000000-0000-0000-0000-000000000002', 'exam', 'Final exam',
   date_trunc('day', now()) + interval '20 days 15 hours', 120, 'Cumulative; one page of notes allowed', null),
  ('11111111-1111-1111-1111-111111111111', 'c0000000-0000-0000-0000-000000000003', 'project', 'Portfolio',
   date_trunc('day', now()) + interval '10 days 4 hours', null, null, 40),
  ('11111111-1111-1111-1111-111111111111', 'c0000000-0000-0000-0000-000000000003', 'assignment', 'Reflection essay',
   date_trunc('day', now()) - interval '3 days' + interval '4 hours', null, null, null);

-- Past "Generate club meeting" events (Wednesdays 7pm, 1 hour, Curry) give quick add something to learn from.
insert into public.events (user_id, title, starts_at, duration_minutes, location, color)
select '11111111-1111-1111-1111-111111111111', 'Generate club meeting',
  ((date_trunc('week', now() at time zone 'America/New_York') - make_interval(weeks => w) + interval '2 days 19 hours') at time zone 'America/New_York'),
  60, 'Curry Student Center', '#7c3aed'
from generate_series(1, 3) as w;

insert into public.events (user_id, title, starts_at, duration_minutes, repeat, weekdays, repeat_until, location, color, notes) values
  ('11111111-1111-1111-1111-111111111111', 'Barkada practice',
   ((date_trunc('week', now() at time zone 'America/New_York') - interval '4 weeks' + interval '1 day 20 hours') at time zone 'America/New_York'),
   90, 'weekly', '{2,6}', current_date + 30, 'Marino Center', '#ea580c', null),
  ('11111111-1111-1111-1111-111111111111', 'Weekend trip',
   date_trunc('day', now()) + interval '5 days 14 hours', 60 * 48, 'once', '{}', null, 'Portland, ME', null, 'Bring the charger');

update public.events set is_completed = true, completed_at = now()
where user_id = '11111111-1111-1111-1111-111111111111' and title = 'Generate club meeting' and starts_at < now() - interval '14 days';

insert into public.saved_colors (user_id, name, hex) values
  ('11111111-1111-1111-1111-111111111111', 'Parties', '#9333ea'),
  ('11111111-1111-1111-1111-111111111111', 'Clubs', '#7c3aed');

update public.profiles set scratch_pad = 'Ask about the lab extension.' where user_id = '11111111-1111-1111-1111-111111111111';

-- Other user: a little data so isolation tests have something to look for -----------------------
insert into public.semesters (id, user_id, name, start_date, end_date) values
  ('b0000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Other semester', current_date - 30, current_date + 60);
insert into public.events (user_id, title, starts_at) values
  ('22222222-2222-2222-2222-222222222222', 'Other user private event', now() + interval '1 day');

-- Copies of both users for the browser tests, one pair per Playwright worker ---------------------
-- dev1@…dev7@ and other1@…other7@. Copy n keeps every id, with its third group set to n (copyId in tests/e2e/helpers.ts).
do $$
declare
  originals constant uuid[] := array['11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222'];
  seeded text;
begin
  for n in 1..7 loop
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
    select instance_id, overlay(id::text placing lpad(n::text, 4, '0') from 15)::uuid, aud, role, replace(email, '@', n || '@'), encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token
    from auth.users where id = any (originals);

    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    select gen_random_uuid(), u.id, u.id::text, jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), 'email', now(), now(), now()
    from auth.users u where u.email in ('dev' || n || '@penciled.local', 'other' || n || '@penciled.local');

    foreach seeded in array array['semesters', 'classes', 'class_patterns', 'coursework', 'events', 'saved_colors'] loop
      execute format(
        $copy$insert into public.%1$I select copied.* from public.%1$I original,
          jsonb_populate_record(null::public.%1$I, regexp_replace(to_jsonb(original)::text,
            '([0-9a-f]{8}-[0-9a-f]{4})-[0-9a-f]{4}-([0-9a-f]{4}-[0-9a-f]{12})', $2, 'g')::jsonb) copied
          where original.user_id = any ($1)$copy$, seeded)
      using originals, '\1-' || lpad(n::text, 4, '0') || '-\2';
    end loop;

    update public.profiles copied set scratch_pad = original.scratch_pad
    from public.profiles original
    where original.user_id = any (originals) and copied.user_id = overlay(original.user_id::text placing lpad(n::text, 4, '0') from 15)::uuid;
  end loop;
end $$;
