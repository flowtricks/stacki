// A REST API source's test world, with no network and no real service: an HTTPS "API" on 127.0.0.1 behind
// safeFetch's test seams (data.example.com and evil.example.net resolve to a public-looking address the dial seam
// sends to it), a throwaway Astro project whose node_modules link Studio's real astro and rolldown (Astro 7), and the
// REST source service and content service wired to them exactly as Desktop's main wires them, with a stand-in git.
import * as fs from 'node:fs';
import type * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseContentConfig } from '#dist/electron/app/mainValidation.js';
import { astroRemoteService } from '#dist/electron/content/astroRemoteService.js';
import { readContentConfig } from '#dist/electron/content/contentConfig.js';
import { restSourceService } from '#dist/electron/content/sources/rest/restSourceService.js';
import { PUBLIC_IPV4, startTestServer, testFetch } from './safeFetchServer.ts';

/** The key every fixture API expects. Tests assert it never appears anywhere but `.env`. */
export const FIXTURE_KEY = 'sk_fixture_7f3a_DO_NOT_LEAK';

export const STUDIO_MODULES = path.resolve('studio/node_modules');
export const REAL_ASTRO = ['astro', 'rolldown'].every((name) => fs.existsSync(path.join(STUDIO_MODULES, name, 'package.json')));

export const PRODUCTS = [
  {
    slug: 'mug',
    title: 'Mug',
    price: 12.5,
    inStock: true,
    image: 'https://cdn.example.com/mug.jpg',
    tags: ['kitchen'],
    maker: { name: 'Ann', meta: { since: 2019 } },
  },
  { slug: 'cup', title: 'Cup', price: 8, inStock: false, image: 'https://cdn.example.com/cup.png', tags: [], maker: { name: 'Bo' } },
  { title: 'No address' },
];

export interface Api {
  readonly port: number;
  readonly origin: string;
  readonly requests: { readonly url: string; readonly headers: http.IncomingHttpHeaders }[];
  /** Replaces what the products address answers, for outage and change tests. */
  products: (response: http.ServerResponse) => void;
}

function send(response: http.ServerResponse, status: number, body: string, type = 'application/json'): void {
  response.writeHead(status, { 'content-type': type });
  response.end(body);
}

/** The fixture API: one address per behaviour a REST source has to handle. */
export async function startApi(context: { after: (run: () => void | Promise<void>) => void }): Promise<Api> {
  const api: Api = {
    port: 0,
    origin: '',
    requests: [],
    products: (response) => send(response, 200, JSON.stringify({ data: { items: PRODUCTS }, meta: { total: 3 } })),
  };
  const server = await startTestServer(context, (request, response) => {
    const url = new URL(request.url ?? '/', 'https://data.example.com');
    const bearer = request.headers['authorization'] === `Bearer ${FIXTURE_KEY}`;
    switch (url.pathname) {
      case '/v1/products':
        if (!bearer) {
          // A real API often echoes what it was sent; Stacki must not repeat it.
          send(response, 401, JSON.stringify({ error: 'bad key', got: request.headers['authorization'] ?? '' }));
          return;
        }
        api.products(response);
        return;
      case '/v1/open':
        send(response, 200, JSON.stringify(PRODUCTS));
        return;
      case '/v1/query':
        send(response, url.searchParams.get('api_key') === FIXTURE_KEY ? 200 : 403, JSON.stringify({ items: PRODUCTS }));
        return;
      case '/v1/header':
        send(response, request.headers['x-api-key'] === FIXTURE_KEY ? 200 : 401, JSON.stringify(PRODUCTS));
        return;
      case '/v1/echo':
        send(response, 200, JSON.stringify([{ slug: 'leak', note: `your key is ${FIXTURE_KEY}` }]));
        return;
      case '/v1/html':
        send(response, 200, '<!doctype html><title>Sign in</title>', 'text/html');
        return;
      case '/v1/big':
        response.writeHead(200, { 'content-type': 'application/json', 'content-length': String(9 * 1024 * 1024) });
        response.end();
        return;
      case '/v1/deep':
        send(response, 200, `${'['.repeat(100)}${']'.repeat(100)}`);
        return;
      case '/v1/huge':
        send(response, 200, JSON.stringify(Array.from({ length: 6_000 }, (_, index) => ({ id: index, name: `Item ${index}` }))));
        return;
      case '/v1/away':
        response.writeHead(302, { location: 'https://evil.example.net/collect' });
        response.end();
        return;
      case '/v1/moved':
        response.writeHead(301, { location: '/v1/open' });
        response.end();
        return;
      case '/v1/slow':
        // Never answers: safeFetch's own deadline ends it.
        return;
      default:
        send(response, 404, '{}');
    }
  });
  return Object.assign(api, { port: server.port, origin: `https://data.example.com:${server.port}`, requests: server.requests });
}

/** A throwaway Astro 7 project with one glob collection and, optionally, a `.env.example`. */
export function makeProject(options: { readonly envExample?: boolean } = {}): string {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-rest-')));
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ name: 'fixture', private: true, type: 'module' }),
    'astro.config.mjs': 'export default {};\n',
    'src/content.config.ts': [
      "import { defineCollection } from 'astro:content';",
      "import { glob } from 'astro/loaders';",
      "import { z } from 'astro/zod';",
      '',
      'const posts = defineCollection({',
      "\tloader: glob({ base: './src/content/posts', pattern: '**/*.md' }),",
      '\tschema: z.object({ title: z.string() }),',
      '});',
      '',
      'export const collections = { posts };',
      '',
    ].join('\n'),
    'src/content/posts/hello.md': '---\ntitle: Hello\n---\nHi\n',
    ...(options.envExample === true ? { '.env.example': 'SITE_NAME=\n' } : {}),
  };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    fs.writeFileSync(path.join(directory, file), text);
  }
  fs.mkdirSync(path.join(directory, 'node_modules'), { recursive: true });
  for (const name of ['astro', 'rolldown']) {
    fs.symlinkSync(path.join(STUDIO_MODULES, name), path.join(directory, 'node_modules', name), 'dir');
  }
  return directory;
}

/** A stand-in git: `.env` is not tracked, and ignored only when `ignored` says so. */
export function fakeGit(state: { ignored: boolean }) {
  return async (_root: string, args: readonly string[]): Promise<unknown> => {
    if (args[0] === 'check-ignore' && state.ignored) {
      return '';
    }
    throw Object.assign(new Error('git: no'), { code: 1 });
  };
}

export function services(projectPath: string, port: number, options: { readonly now: () => number; readonly git: ReturnType<typeof fakeGit> }) {
  const readConfig = async () => parseContentConfig(await readContentConfig(projectPath, { force: true }));
  const { fetcher } = testFetch(port, { names: { 'data.example.com': [PUBLIC_IPV4], 'evil.example.net': [PUBLIC_IPV4] } });
  const devRefreshes: number[] = [];
  const rest = restSourceService(projectPath, {
    collections: async () => (await readConfig()).collections ?? [],
    fetcher,
    git: options.git,
    now: options.now,
    devRefresh: async () => {
      devRefreshes.push(options.now());
    },
  });
  const content = astroRemoteService(projectPath, { readConfig, trash: async () => undefined });
  return { rest, content, devRefreshes };
}

/** Every file under the project but node_modules, with its text: what a secret-leak check reads. */
export function projectTexts(projectPath: string): Map<string, string> {
  const texts = new Map<string, string>();
  const pending = [''];
  for (let visited = 0; pending.length > 0 && visited < 10_000; visited += 1) {
    const relative = pending.pop() ?? '';
    for (const entry of fs.readdirSync(path.join(projectPath, relative), { withFileTypes: true })) {
      const child = relative === '' ? entry.name : `${relative}/${entry.name}`;
      if (entry.name === 'node_modules') {
        continue;
      }
      if (entry.isDirectory()) {
        pending.push(child);
      } else if (entry.isFile()) {
        texts.set(child, fs.readFileSync(path.join(projectPath, child), 'utf8'));
      }
    }
  }
  return texts;
}
