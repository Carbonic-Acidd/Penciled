-- Light/dark choice, saved to the account so it follows the user across devices.
-- Table-level grants (init schema, grant_service_role) already cover the new column.
alter table public.profiles add column theme text not null default 'light' check (theme in ('light', 'dark'));
