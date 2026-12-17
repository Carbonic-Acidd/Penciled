-- Live refresh across devices: Supabase Realtime sends row changes on these tables to the signed-in owner (RLS applies).
-- Secrets and push subscriptions stay out. Deletes carry only the primary key (no row data).
alter publication supabase_realtime add table
  public.semesters,
  public.classes,
  public.class_patterns,
  public.coursework,
  public.events,
  public.occurrence_completions,
  public.review_items;
