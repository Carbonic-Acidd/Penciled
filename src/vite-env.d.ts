interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_ANON_KEY: string;
  readonly VITE_VAPID_PUBLIC_KEY?: string;
  /** iCloud link of the prebuilt Penciled shortcut; without it the setup page shows how to build one. */
  readonly VITE_SHORTCUT_URL?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
