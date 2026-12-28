import type { z } from 'zod';

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function errorResponse(status: number, message: string): Response {
  return json({ error: message }, status);
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: 'unclear' | 'not_found' | 'ambiguous' | 'already_done' | 'no_key',
    public subject?: string,
  ) {
    super(message);
  }
}

/** Parse and validate a JSON body; throws HttpError(400) on bad input. */
export async function readJson<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new HttpError(400, 'Body must be JSON');
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  return parsed.data;
}

export function toHttpError(err: unknown): HttpError {
  if (err instanceof HttpError) return err;
  console.error(err);
  return new HttpError(500, 'Something went wrong');
}

/** Wrap a handler so HttpErrors become JSON responses and anything else a logged 500. */
export function handle(fn: (request: Request) => Promise<Response>): (request: Request) => Promise<Response> {
  return async (request) => {
    try {
      return await fn(request);
    } catch (err) {
      const { status, message } = toHttpError(err);
      return errorResponse(status, message);
    }
  };
}
