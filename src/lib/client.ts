import { later } from './later';

export const client = later(() => import('./supabase'));
