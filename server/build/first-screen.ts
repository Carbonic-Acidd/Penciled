import path from 'node:path';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { runnerImport, type Plugin, type ResolvedConfig, type Rollup } from 'vite';
import { ASK, BUSY, OTHER, SUBMIT } from '../../src/features/auth/login-words.js';

const LOGIN_PAGE = 'src/features/auth/login-page.tsx';
const CALENDAR = ['src/lib/supabase.ts', 'src/app/app.tsx'];
const OTHER_PAGES = ['src/app/pages.tsx'];

const BEFORE_SCRIPT = `
  #root[data-mode] .roll, #root[data-sent] .btn .roll { display: none; }
  #root[data-mode] .btn::after { content: '${SUBMIT.up}'; }
  #root[data-mode] .switch::before { content: '${ASK.up} '; }
  #root[data-mode] .switch button::after { content: '${OTHER.up}'; }
  #root[data-sent] .btn::after { content: '${BUSY.in}'; }
  #root[data-sent][data-mode] .btn::after { content: '${BUSY.up}'; }`;

function showFirstScreen(calendar: string[], otherPages: string[]) {
  const root = document.getElementById('root')!;
  const preload = () => {
    for (const href of location.pathname === '/' ? calendar : otherPages) document.head.append(Object.assign(document.createElement('link'), { rel: 'modulepreload', href }));
  };
  if (Object.keys(localStorage).some((k) => /^sb-.+-auth-token$/.test(k))) return preload();
  if (/[#&]access_token=/.test(location.hash)) return;
  root.append((document.getElementById('login') as HTMLTemplateElement).content);
  root.onsubmit = (e) => {
    e.preventDefault();
    root.dataset.sent = '';
  };
  root.onclick = (e) => {
    if (root.dataset.sent !== undefined || !(e.target as Element).closest('.switch button')) return;
    if (root.dataset.mode) delete root.dataset.mode;
    else root.dataset.mode = 'up';
  };
  requestAnimationFrame(() => setTimeout(preload));
}

export function withBuiltAssets(html: string, bundle: Rollup.OutputBundle): string {
  const built = Object.values(bundle).flatMap((file) => (file.type === 'asset' ? file.originalFileNames.map((from) => [from, file.fileName]) : []));
  const out = built.reduce((text, [from, to]) => text.replaceAll(`"/${from}"`, `"/${to}"`), html);
  const missing = out.match(/"\/src\/[^"]*"/);
  if (missing) throw new Error(`The login page in index.html uses ${missing[0]}, which isn’t in the build.`);
  return out;
}

export function filesFor(sources: string[], root: string, bundle: Rollup.OutputBundle): string[] {
  const files = new Set<string>();
  const add = (chunk: Rollup.OutputAsset | Rollup.OutputChunk | undefined) => {
    if (chunk?.type !== 'chunk' || chunk.isEntry || files.has(`/${chunk.fileName}`)) return;
    files.add(`/${chunk.fileName}`);
    chunk.imports.forEach((name) => add(bundle[name]));
  };
  for (const source of sources) {
    const chunk = Object.values(bundle).find((f) => f.type === 'chunk' && !f.isEntry && f.moduleIds.includes(path.join(root, source)));
    if (!chunk) throw new Error(`${source} is in the first script now, so it loads before the first screen.`);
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
        const script = `(${showFirstScreen})(${[CALENDAR, OTHER_PAGES].map((sources) => JSON.stringify(filesFor(sources, root, bundle!)))})`;
        return html.replace('</head>', () => `<style>${BEFORE_SCRIPT}</style></head>`).replace('<div id="root"></div>', () => `<div id="root"></div>\n    <template id="login">${login}</template>\n    <script>${script}</script>`);
      },
    },
  };
}
