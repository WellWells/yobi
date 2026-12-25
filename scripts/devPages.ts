import * as fs from 'node:fs';
import type { ServerResponse } from 'node:http';
import * as path from 'node:path';
import type { Plugin } from 'vite';
import type { DevBundle } from './devBuild.ts';

const PAGES: Readonly<Record<string, string>> = {
  '/': 'index.html',
  '/capture.html': 'capture.html',
  '/prompt.html': 'prompt.html',
};

export const ASSET_TYPES: Readonly<Record<string, string>> = {
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

const FOLLOW_SCRIPT = '/@built-page/follow.js';
const FOLLOW_STREAM = '/@built-page/changes';
const RELOAD = 'data: reload\n\n';

export interface BuiltPages {
  plugin: Plugin;
  show(): void;
  follow(pages: DevBundle): Promise<void>;
  reload(): void;
}

export function builtPages(dir: string): BuiltPages {
  let shown = false;
  const listening = new Set<ServerResponse>();
  const reload = (): void => { for (const page of listening) page.write(RELOAD); };

  return {
    show: () => { shown = true; },
    follow: async (pages) => {
      if (await pages.ensure() !== 'built' || !shown) return;
      shown = false;
      reload();
    },
    reload,
    plugin: {
      name: 'built-pages',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const { pathname, searchParams } = new URL(req.url ?? '/', 'http://localhost');
          const send = (file: string, type: string, caching: string, edit = (body: Buffer): Buffer | string => body): void => {
            fs.readFile(path.join(dir, file), (error, body) => {
              if (error) return next();
              res.writeHead(200, { 'content-type': type, 'cache-control': caching });
              res.end(edit(body));
            });
          };

          if (pathname === FOLLOW_SCRIPT) {
            res.writeHead(200, { 'content-type': 'text/javascript' });
            res.end(`new EventSource('${FOLLOW_STREAM}').onmessage = () => location.reload();`);
            return;
          }
          if (pathname === FOLLOW_STREAM) {
            res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
            res.write(shown ? ': listening\n\n' : RELOAD);
            listening.add(res);
            res.once('close', () => listening.delete(res));
            return;
          }

          const type = ASSET_TYPES[path.extname(pathname)];
          if (type && pathname.startsWith('/assets/')) return send(pathname, type, 'max-age=31536000, immutable');

          const page = PAGES[pathname];
          if (!page || !shown || searchParams.has('live')) return next();
          const follow = page === 'index.html' ? `<script src="${FOLLOW_SCRIPT}"></script>` : '';
          send(page, 'text/html', 'no-store', (html) => html.toString('utf8').replace('</head>', `${follow}</head>`));
        });
      },
    },
  };
}
