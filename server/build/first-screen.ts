import path from 'node:path';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { runnerImport, type Plugin, type ResolvedConfig, type Rollup } from 'vite';

const LOGIN_PAGE = 'src/features/auth/login-page.tsx';
const SIGNED_IN = ['src/app/app.tsx', 'src/lib/auth-client.ts', 'src/lib/row-changes.ts'];

function showFirstScreen(signedInFiles: string[]) {
  const root = document.getElementById('root')!;
  if (Object.keys(localStorage).some((k) => /^sb-.+-auth-token$/.test(k))) {
    for (const href of signedInFiles) document.head.append(Object.assign(document.createElement('link'), { rel: 'modulepreload', href }));
    return;
  }
  if (/[#&]access_token=/.test(location.hash)) return;
  root.append((document.getElementById('login') as HTMLTemplateElement).content);
  root.onsubmit = (e) => {
    e.preventDefault();
    root.dataset.submitted = '';
  };
}

export function withBuiltAssets(html: string, bundle: Rollup.OutputBundle): string {
  const built = Object.values(bundle).flatMap((file) => (file.type === 'asset' ? file.originalFileNames.map((from) => [from, file.fileName]) : []));
  const out = built.reduce((text, [from, to]) => text.replaceAll(`"/${from}"`, `"/${to}"`), html);
  const missing = out.match(/"\/src\/[^"]*"/);
  if (missing) throw new Error(`The login page in index.html uses ${missing[0]}, which isn’t in the build.`);
  return out;
}

export function signedInFiles(root: string, bundle: Rollup.OutputBundle): string[] {
  const files = new Set<string>();
  const add = (chunk: Rollup.OutputAsset | Rollup.OutputChunk | undefined) => {
    if (chunk?.type !== 'chunk' || chunk.isEntry || files.has(`/${chunk.fileName}`)) return;
    files.add(`/${chunk.fileName}`);
    chunk.imports.forEach((name) => add(bundle[name]));
  };
  for (const source of SIGNED_IN) {
    const chunk = Object.values(bundle).find((f) => f.type === 'chunk' && f.facadeModuleId === path.join(root, source));
    if (!chunk) throw new Error(`${source} isn’t a chunk of its own any more, so it loads before the first screen.`);
    add(chunk);
  }
  return [...files];
}

export function firstScreen(): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'penciled-first-screen',
    apply: 'build',
    configResolved: (resolved) => void (config = resolved),
    transformIndexHtml: {
      order: 'post',
      async handler(html, { bundle }) {
        const { root, env } = config;
        const define = Object.fromEntries(Object.entries(env).map(([k, v]) => [`import.meta.env.${k}`, JSON.stringify(v)]));
        const { module } = await runnerImport<typeof import('../../src/features/auth/login-page.tsx')>(path.join(root, LOGIN_PAGE), { root, configFile: false, define });
        const login = withBuiltAssets(renderToString(createElement(module.LoginPage)), bundle!);
        const script = `(${showFirstScreen})(${JSON.stringify(signedInFiles(root, bundle!))})`;
        return html.replace('<div id="root"></div>', () => `<div id="root"></div>\n    <template id="login">${login}</template>\n    <script>${script}</script>`);
      },
    },
  };
}
