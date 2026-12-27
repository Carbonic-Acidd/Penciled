update public.profiles set theme = 'light' where theme = 'auto';
alter table public.profiles
  drop constraint profiles_theme_check,
  add constraint profiles_theme_check check (theme in ('light', 'dark'));
