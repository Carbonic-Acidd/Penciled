interface ImportMetaEnv {
  readonly VITE_VAPID_PUBLIC_KEY?: string;
  /** iCloud link of the prebuilt Penciled shortcut; without it the setup page shows how to build one. */
  readonly VITE_SHORTCUT_URL?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
