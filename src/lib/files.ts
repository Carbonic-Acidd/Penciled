import { MAX_PART_BYTES } from '../../shared/syllabus';
import { answerOf, request } from './session';

async function send<T>(method: string, params: Record<string, string> | string[][], body?: Blob): Promise<T> {
  const headers = body && { 'Content-Type': 'application/pdf' };
  return answerOf<T>(await request(`/api/syllabus?${new URLSearchParams(params)}`, { method, headers, body }));
}

export async function uploadFile(path: string, file: Blob): Promise<void> {
  const parts = Math.max(1, Math.ceil(file.size / MAX_PART_BYTES));
  try {
    for (let part = 0; part < parts; part++) {
      await send('PUT', { path, part: String(part), parts: String(parts) }, file.slice(part * MAX_PART_BYTES, (part + 1) * MAX_PART_BYTES, 'application/pdf'));
    }
  } catch (e) {
    await removeFiles([path]);
    throw e;
  }
}

export const moveFile = (path: string, to: string) => send<unknown>('PATCH', { path, to });

export const fileLink = async (path: string) => (await send<{ url: string }>('GET', { path })).url;

export async function removeFiles(paths: string[]): Promise<void> {
  await send('DELETE', paths.map((path) => ['path', path])).catch((e: unknown) => console.error(e));
}
