import { HttpError } from '../http.js';
import type { CanvasAssignment, CanvasClient, CanvasCourse } from './client.js';

/** Canvas REST API with a personal access token. Follows Link-header pagination. */
export function httpClient(baseUrl: string, token: string): CanvasClient {
  async function getAll<T>(path: string): Promise<T[]> {
    const out: T[] = [];
    let url: string | null = new URL(path, baseUrl).toString();
    for (let page = 0; url && page < 50; page++) {
      const res: Response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
      if (res.status === 401) throw new HttpError(400, 'Canvas rejected your token. It may have expired: create a new one in Canvas and paste it in Settings → Canvas.');
      if (!res.ok) throw new Error(`Canvas ${res.status} for ${new URL(url).pathname}`);
      out.push(...((await res.json()) as T[]));
      url = res.headers.get('link')?.match(/<([^>]+)>;\s*rel="next"/)?.[1] ?? null;
    }
    return out;
  }
  return {
    listCourses: () => getAll<CanvasCourse>('/api/v1/courses?enrollment_state=active&per_page=100'),
    listAssignments: (courseId) => getAll<CanvasAssignment>(`/api/v1/courses/${courseId}/assignments?include[]=submission&per_page=100`),
  };
}
