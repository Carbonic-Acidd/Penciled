import { decrypt } from '../crypto.js';
import type { Db } from '../supabase.js';
import { fixtureClient } from './client-fixture.js';
import { httpClient } from './client-http.js';

export type CanvasCourse = { id: number; name: string; course_code?: string };
export type CanvasAssignment = {
  id: number;
  course_id: number;
  name: string;
  due_at: string | null;
  html_url: string;
  submission_types: string[];
  is_quiz_assignment?: boolean;
  submission?: { workflow_state: string; submitted_at: string | null } | null;
};

export interface CanvasClient {
  listCourses(): Promise<CanvasCourse[]>;
  listAssignments(courseId: number): Promise<CanvasAssignment[]>;
}

/**
 * The user's Canvas: the real API when they saved a token, built-in fixtures when
 * CANVAS_USE_FIXTURES=true (local dev), otherwise null (not connected).
 */
export async function getCanvasClient(service: Db, userId: string): Promise<CanvasClient | null> {
  const [{ data: secrets }, { data: profile }] = await Promise.all([
    service.from('user_secrets').select('canvas_token_encrypted').eq('user_id', userId).maybeSingle(),
    service.from('profiles').select('canvas_base_url').eq('user_id', userId).single(),
  ]);
  if (secrets?.canvas_token_encrypted) return httpClient(profile!.canvas_base_url, decrypt(secrets.canvas_token_encrypted));
  if (process.env.CANVAS_USE_FIXTURES === 'true') return fixtureClient();
  return null;
}
