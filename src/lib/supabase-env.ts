export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL;
export const ANON_KEY: string = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const SESSION_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;
