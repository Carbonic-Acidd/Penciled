alter table public.classes add column grade_weights jsonb check (grade_weights is null or jsonb_typeof(grade_weights) = 'object');
alter table public.coursework add column score numeric(5,2) check (score between 0 and 200);
