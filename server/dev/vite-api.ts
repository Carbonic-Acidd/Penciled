import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

// Dev-only: route /api/* to the same api/*.ts web-standard handlers Vercel runs in production.
export function devApi(): Plugin {
  return {
    name: 'stayahead-dev-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
        if (!url.pathname.startsWith('/api/')) return next();
        const route = url.pathname.slice('/api/'.length).replace(/\/$/, '');
        const file = path.join(server.config.root, 'api', `${route}.ts`);
        if (!/^[a-z0-9-]+(\/[a-z0-9-]+)*$/.test(route) || !existsSync(file)) {
          res.statusCode = 404;
          return res.end('Not found');
        }
        try {
          const mod = await server.ssrLoadModule(`/api/${route}.ts`);
          const method = req.method ?? 'GET';
          const handler = mod[method] as ((r: Request) => Promise<Response> | Response) | undefined;
          if (!handler) {
            res.statusCode = 405;
            return res.end('Method not allowed');
          }
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(chunk as Buffer);
          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) {
            if (typeof v === 'string') headers.set(k, v);
            else if (Array.isArray(v)) headers.set(k, v.join(', '));
          }
          const hasBody = method !== 'GET' && method !== 'HEAD' && chunks.length > 0;
          const response = await handler(
            new Request(url, { method, headers, body: hasBody ? Buffer.concat(chunks) : undefined }),
          );
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (err) {
          server.ssrFixStacktrace(err as Error);
          console.error(err);
          res.statusCode = 500;
          res.end('Internal error');
        }
      });
    },
  };
}
