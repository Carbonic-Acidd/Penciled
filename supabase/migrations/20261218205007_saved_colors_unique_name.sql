-- One saved color per name (case and surrounding spaces ignored): a double tap on "Save and use" made two.
-- Items store the hex itself, not a saved color id, so dropping the extra rows breaks nothing. Keep the oldest.
delete from public.saved_colors a
using public.saved_colors b
where a.user_id = b.user_id
  and lower(btrim(a.name)) = lower(btrim(b.name))
  and (a.created_at, a.id) > (b.created_at, b.id);

create unique index saved_colors_user_id_name_key on public.saved_colors (user_id, lower(btrim(name)));
