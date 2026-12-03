// Goal: a "Google Sheet or CSV link" source end to end in the content service, as Desktop's handlers (with a fetcher)
// and Studio's server (without one) call it: previewing a pasted link (a public Google sheet behind Google's download
// redirect, a published sheet, a plain CSV link), every way a fetch is refused (a private sheet's sign-in redirect and
// HTML page, a redirect to a private address, too large, too slow, the wrong type, 404), adding exactly what the plan
// showed (config, both loader files, the saved copy; one undo step), the read-only listing from the cache or the saved
// copy, Refresh (rows, saved copy, dev server asked by loader name, the 30 s rate limit, the stale state after a failed
// attempt), replacing the link (same columns only), removing the source (the saved copy kept), and Studio's rules.
// Method: throwaway projects whose node_modules link Studio's real astro and rolldown (an Astro 7 install), read by
// Stacki's real content config reader. A local HTTPS server stands in for Google and a CSV host under their real
// names (test/helpers/sheetServer.ts), reached through safeFetch's test seams. No network. Without Studio's
// dependencies the suite skips and says why.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { readContentConfig, stopAllServices } from '#dist/electron/content/contentConfig.js';
import { parseContentConfig } from '#dist/electron/app/mainValidation.js';
import { astroRemoteService } from '#dist/electron/content/astroRemoteService.js';
import { CSV_LOADER_SOURCE } from '#dist/shared/properties/dataSources/csv/csvLoaderSource.js';
import { SHEET_LOADER_SOURCE } from '#dist/shared/properties/cmsSources/sheet/sheetLoaderSource.js';
import { parseSourcePlan, parseSourceStep } from '#dist/shared/properties/cmsSources/csvSourceContract.js';
import { parseSheetPreview, parseSheetRefreshed, parseSheetStatus } from '#dist/shared/properties/cmsSources/sheet/sheetSourceContract.js';
import { parseRemoteDocumentList } from '#dist/shared/properties/cmsRemote.js';
import { scratchFolder, sheetFetch, startSheetServer } from '../../../helpers/sheetServer.ts';
import { escapeRegExp } from '../../../helpers/codeLiteral.js';

const STUDIO_MODULES = path.resolve('studio/node_modules');
const REAL = ['astro', 'rolldown'].every((name) => fs.existsSync(path.join(STUDIO_MODULES, name, 'package.json')));
const realOnly = REAL ? {} : { skip: 'studio/node_modules has no astro and rolldown (run npm --prefix studio ci)' };

const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd';
const SHARE_LINK = `https://docs.google.com/spreadsheets/d/${ID}/edit?usp=sharing#gid=0`;
const EXPORT = `https://docs.google.com/spreadsheets/d/${ID}/export?format=csv&gid=0`;
const LOCATIONS = 'slug,City,Phone,Open\nlondon,London,+44 20,yes\nparis,Paris,,no\n';

const CONFIG = `import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const posts = defineCollection({
\tloader: glob({ base: './src/content/posts', pattern: '**/*.md' }),
\tschema: z.object({ title: z.string() }),
});

export const collections = { posts };
`;

test.after(() => stopAllServices());

function project(context: { after: (run: () => void) => void }): string {
  const directory = scratchFolder(context, 'stacki-sheet-source-');
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ name: 'fixture', private: true, type: 'module' }),
    'astro.config.mjs': 'export default {};\n',
    'src/content.config.ts': CONFIG,
    'src/content/posts/hello.md': '---\ntitle: Hello\n---\nHi\n',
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

type Fetcher = ReturnType<typeof sheetFetch>;

function serviceOf(projectPath: string, fetcher: Fetcher | undefined, refreshed: string[][] = []) {
  return astroRemoteService(projectPath, {
    readConfig: async () => parseContentConfig(await readContentConfig(projectPath, { force: true })),
    trash: async () => assert.fail('nothing is trashed'),
    ...(fetcher === undefined
      ? {}
      : {
          sheetFetch: fetcher,
          refreshDevServer: async (loaders: readonly string[]) => {
            refreshed.push([...loaders]);
          },
        }),
  });
}

const read = (projectPath: string, file: string) => {
  const absolute = path.join(projectPath, file);
  return fs.existsSync(absolute) ? fs.readFileSync(absolute, 'utf8') : undefined;
};

/** The message a refusal carries (DescribedError), for pinning the sentence. */
async function refusal(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error: unknown) {
    assert.ok(error instanceof Error);
    return error.message;
  }
  return assert.fail('expected a refusal');
}

// Google's two hops for a shared sheet: the export answers with a redirect to a download host, which serves the CSV.
function googleSheet(rows: () => string): Parameters<typeof startSheetServer>[1] {
  return (request, response) => {
    const host = String(request.headers.host ?? '');
    if (host === 'docs.google.com' && (request.url ?? '').startsWith(`/spreadsheets/d/${ID}/export`)) {
      response.writeHead(307, { location: 'https://doc-0s-1c-sheets.googleusercontent.com/export/abc/def?format=csv' });
      response.end();
      return;
    }
    if (host.endsWith('.googleusercontent.com')) {
      response.writeHead(200, { 'content-type': 'text/csv' });
      response.end(rows());
      return;
    }
    response.writeHead(404);
    response.end();
  };
}

const SPEC = {
  collection: 'locations',
  link: SHARE_LINK,
  delimiter: 'comma',
  header: 'first-row',
  idColumn: 'slug',
  fields: [
    { column: 'slug', type: 'text' },
    { column: 'City', type: 'text' },
    { column: 'Phone', type: 'text' },
    { column: 'Open', type: 'boolean' },
  ],
  snapshot: 'save',
} as const;

test('a public Google sheet: preview, review, add, the read-only table, refresh, undo and remove', realOnly, async (context) => {
  let rows = LOCATIONS;
  const server = await startSheetServer(
    context,
    googleSheet(() => rows),
  );
  const projectPath = project(context);
  const devRefreshes: string[][] = [];
  const service = serviceOf(projectPath, sheetFetch(server.port), devRefreshes);

  // The preview: the pasted share link becomes the sheet's export, fetched through Google's download redirect.
  const fetchStartedMs = Date.now();
  const preview = parseSheetPreview(
    await service.sheetRead({ kind: 'preview', preview: { link: SHARE_LINK, fetch: 'again', delimiter: 'detect', header: 'first-row' } }),
  );
  assert.equal(preview.link.kind, 'google-sheet');
  assert.equal(preview.link.exportUrl, EXPORT);
  assert.equal(preview.link.openUrl, `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0`);
  assert.equal(preview.link.tab, '0');
  assert.ok(preview.preview.kind === 'table');
  assert.deepEqual(
    preview.preview.columns.map((column) => [column.name, column.guess]),
    [
      ['slug', 'text'],
      ['City', 'text'],
      ['Phone', 'text'],
      ['Open', 'boolean'],
    ],
  );
  assert.equal(preview.preview.idSuggestion, 'slug');
  assert.deepEqual(
    server.requests.map((request) => request.host),
    ['docs.google.com', 'doc-0s-1c-sheets.googleusercontent.com'],
  );
  for (const request of server.requests) {
    assert.equal(request.headers.cookie, undefined, 'no cookie is ever sent');
    assert.equal(request.headers.authorization, undefined, 'no credential is ever sent');
  }

  // The review: every file the add writes, nothing written yet, and no second fetch (the preview's rows are kept).
  const plan = parseSourcePlan(await service.sourcePlan({ kind: 'add-sheet', spec: SPEC }));
  assert.equal(plan.kind, 'plan');
  assert.deepEqual(
    plan.files.map((file) => [file.path, file.action]),
    [
      ['src/content.config.ts', 'change'],
      ['src/loaders/table-file.ts', 'create'],
      ['src/loaders/sheet-link.ts', 'create'],
      ['src/data/locations.snapshot.csv', 'create'],
    ],
  );
  assert.equal(server.requests.length, 2, 'the review reuses the preview’s fetch');
  const config = plan.files[0]?.text ?? '';
  assert.match(config, /import \{ sheetLoader \} from '\.\/loaders\/sheet-link';/);
  assert.match(config, /import \{ csvBoolean \} from '\.\/loaders\/table-file';/);
  assert.match(
    config,
    new RegExp(`loader: sheetLoader\\(\\{ url: '${escapeRegExp(EXPORT)}', idColumn: 'slug', snapshot: 'src/data/locations.snapshot.csv' \\}\\)`),
  );
  assert.match(config, /city: z\.string\(\)\.optional\(\),/);
  assert.match(config, /open: csvBoolean\.optional\(\),/);
  assert.match(config, /slug: z\.string\(\),/);
  assert.equal(read(projectPath, 'src/loaders/sheet-link.ts'), undefined, 'nothing is written by a review');

  // The add writes exactly what was reviewed, as one undo step.
  const step = parseSourceStep(await service.sheetEdit({ kind: 'add', spec: SPEC, revision: plan.revision }));
  assert.equal(read(projectPath, 'src/content.config.ts'), config);
  assert.equal(read(projectPath, 'src/loaders/sheet-link.ts'), SHEET_LOADER_SOURCE);
  assert.equal(read(projectPath, 'src/loaders/table-file.ts'), CSV_LOADER_SOURCE);
  assert.equal(read(projectPath, 'src/data/locations.snapshot.csv'), LOCATIONS);

  // The table: read-only rows from what was fetched, the source recognised as a sheet link.
  const list = parseRemoteDocumentList(await service.documents('locations'));
  assert.deepEqual(
    list.documents.map((document) => document.title),
    ['london', 'paris'],
  );
  assert.equal(list.source?.kind, 'sheet-link');
  assert.deepEqual(list.source?.access, { kind: 'read', reason: 'web-source' });
  const status = parseSheetStatus(await service.sheetRead({ kind: 'status', collection: 'locations' }));
  assert.equal(status.refresh, 'here');
  assert.equal(status.failedAtMs, undefined);
  assert.equal(status.snapshot, 'src/data/locations.snapshot.csv');
  // Fetched by this test: no earlier than the review began, no later than now.
  assert.ok(status.fetchedAtMs !== undefined, 'the fetch time is kept');
  assert.ok(status.fetchedAtMs >= fetchStartedMs, 'fetched by the preview above, not before');
  assert.ok(status.fetchedAtMs <= Date.now(), 'and not in the future');
  assert.match(await refusal(() => service.write({ id: list.documents[0]?.id ?? '', field: 'city', value: 'X' })), /read-only/);

  // Undo the add: every file back as it was. Redo: back again.
  await service.sourceRevert(step.undo, 'undo');
  assert.equal(read(projectPath, 'src/content.config.ts'), CONFIG);
  assert.equal(read(projectPath, 'src/loaders/sheet-link.ts'), undefined);
  assert.equal(read(projectPath, 'src/data/locations.snapshot.csv'), undefined, 'the saved copy was created by the step');
  await service.sourceRevert(step.undo, 'redo');
  assert.equal(read(projectPath, 'src/content.config.ts'), config);

  // Refresh: new rows from the sheet, the saved copy rewritten, the dev server asked to sync only the sheet loader.
  rows = `${LOCATIONS}rome,Rome,,yes\n`;
  const refreshed = parseSheetRefreshed(await service.sheetEdit({ kind: 'refresh', collection: 'locations' }));
  assert.equal(refreshed.rowCount, 3);
  assert.equal(read(projectPath, 'src/data/locations.snapshot.csv'), rows);
  assert.deepEqual(devRefreshes, [['stacki-sheet']]);
  assert.deepEqual(
    parseRemoteDocumentList(await service.documents('locations')).documents.map((document) => document.title),
    ['london', 'paris', 'rome'],
  );
  // One fetch per source per 30 s.
  assert.match(await refusal(() => service.sheetEdit({ kind: 'refresh', collection: 'locations' })), /Try again in \d+ s/);

  // The add's undo step is refused now: the refresh rewrote the saved copy it wrote (a later change wins).
  await assert.rejects(service.sourceRevert(step.undo, 'undo'), /changed outside Stacki/);

  // Remove: the collection and both unused loader files go; the saved copy stays.
  const removal = parseSourcePlan(await service.sourcePlan({ kind: 'remove', collection: 'locations' }));
  assert.equal(removal.kind, 'plan');
  assert.deepEqual(
    removal.files.map((file) => [file.path, file.action]),
    [
      ['src/content.config.ts', 'change'],
      ['src/loaders/sheet-link.ts', 'remove'],
      ['src/loaders/table-file.ts', 'remove'],
    ],
  );
  await service.sourceRemove('locations', removal.revision);
  assert.equal(read(projectPath, 'src/content.config.ts'), CONFIG);
  assert.equal(read(projectPath, 'src/data/locations.snapshot.csv'), rows, 'the saved copy is never deleted');
});

test('replacing the link: the same columns change only the link; other columns are refused', realOnly, async (context) => {
  const server = await startSheetServer(context, (request, response) => {
    const url = request.url ?? '';
    response.writeHead(200, { 'content-type': 'text/csv' });
    response.end(url.startsWith('/other') ? 'slug,Town\nx,X\n' : url.startsWith('/copy') ? 'slug,City,Phone,Open\noslo,Oslo,,no\n' : LOCATIONS);
  });
  const projectPath = project(context);
  const service = serviceOf(projectPath, sheetFetch(server.port));
  const spec = { ...SPEC, link: 'https://sheet.example.com/locations.csv', snapshot: 'none' } as const;
  await service.sheetRead({ kind: 'preview', preview: { link: spec.link, fetch: 'again', delimiter: 'detect', header: 'first-row' } });
  const plan = parseSourcePlan(await service.sourcePlan({ kind: 'add-sheet', spec }));
  assert.ok(plan.kind === 'plan');
  assert.deepEqual(
    plan.files.map((file) => file.path),
    ['src/content.config.ts', 'src/loaders/table-file.ts', 'src/loaders/sheet-link.ts'],
    'no saved copy when the person turned it off',
  );
  await service.sheetEdit({ kind: 'add', spec, revision: plan.revision });
  const before = read(projectPath, 'src/content.config.ts') ?? '';

  const same = parseSourcePlan(await service.sourcePlan({ kind: 'replace-sheet-link', collection: 'locations', link: 'https://sheet.example.com/copy.csv' }));
  assert.ok(same.kind === 'plan');
  assert.deepEqual(
    same.files.map((file) => [file.path, file.action]),
    [['src/content.config.ts', 'change']],
  );
  assert.equal(same.files[0]?.text, before.replace('https://sheet.example.com/locations.csv', 'https://sheet.example.com/copy.csv'));
  const step = parseSourceStep(
    await service.sheetEdit({ kind: 'replace-link', collection: 'locations', link: 'https://sheet.example.com/copy.csv', revision: same.revision }),
  );
  assert.equal(read(projectPath, 'src/content.config.ts'), same.files[0]?.text);
  await service.sourceRevert(step.undo, 'undo');
  assert.equal(read(projectPath, 'src/content.config.ts'), before);

  assert.match(
    await refusal(() => service.sourcePlan({ kind: 'replace-sheet-link', collection: 'locations', link: 'https://sheet.example.com/other.csv' })),
    /columns don’t match/,
  );
});

test('every way a fetch is refused, in the person’s words', realOnly, async (context) => {
  const server = await startSheetServer(context, (request, response) => {
    const host = String(request.headers.host ?? '');
    const url = request.url ?? '';
    if (host === 'docs.google.com' && url.includes('private')) {
      // Google's answer for a sheet that is not shared: its sign-in page.
      response.writeHead(302, { location: 'https://accounts.google.com/v3/signin/identifier?continue=x' });
      response.end();
      return;
    }
    if (host === 'docs.google.com' && url.includes('signin')) {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end('<!doctype html><title>Sign in</title>');
      return;
    }
    if (host === 'docs.google.com' && url.includes('inward')) {
      response.writeHead(307, { location: 'https://inward.googleusercontent.com/x.csv' });
      response.end();
      return;
    }
    if (url.startsWith('/big')) {
      response.writeHead(200, { 'content-type': 'text/csv' });
      response.end(`slug\n${'a'.repeat(9 * 1024 * 1024)}\n`);
      return;
    }
    if (url.startsWith('/slow')) {
      response.writeHead(200, { 'content-type': 'text/csv' });
      response.write('slug\n');
      return; // Never ends: the deadline does.
    }
    if (url.startsWith('/json')) {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{"rows":[]}');
      return;
    }
    if (url.startsWith('/page')) {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end('<html><body>Our data</body></html>');
      return;
    }
    if (url.startsWith('/elsewhere')) {
      response.writeHead(302, { location: 'https://127.0.0.1/a.csv' });
      response.end();
      return;
    }
    response.writeHead(404);
    response.end();
  });
  const projectPath = project(context);
  const service = serviceOf(projectPath, sheetFetch(server.port, { privateNames: ['inward.googleusercontent.com'] }));
  const preview = (link: string) => service.sheetRead({ kind: 'preview', preview: { link, fetch: 'again', delimiter: 'detect', header: 'first-row' } });
  const sheet = (marker: string) => `https://docs.google.com/spreadsheets/d/${marker}${'x'.repeat(40)}/edit`;

  assert.equal(await refusal(() => preview(sheet('private'))), 'This sheet isn’t shared. Set it to ‘Anyone with the link can view’.');
  assert.equal(
    server.requests.some((request) => request.host.startsWith('accounts.')),
    false,
    'Stacki never follows a sheet to Google’s sign-in',
  );
  assert.equal(await refusal(() => preview(sheet('signin'))), 'This sheet isn’t shared. Set it to ‘Anyone with the link can view’.');
  assert.equal(await refusal(() => preview(sheet('missing'))), 'Google Sheets can’t find this sheet. Check the link.');
  assert.match(await refusal(() => preview(sheet('inward'))), /this computer or a private network/, 'a redirect to a private address is refused by safeFetch');
  assert.match(await refusal(() => preview('https://sheet.example.com/big.csv')), /larger than 8 MB/);
  assert.match(await refusal(() => preview('https://sheet.example.com/json.csv')), /kind of data/);
  assert.equal(await refusal(() => preview('https://sheet.example.com/page')), 'That link opens a web page, not a CSV file.');
  assert.equal(await refusal(() => preview('https://sheet.example.com/elsewhere.csv')), 'That link sends Stacki to another site, so Stacki doesn’t follow it.');
  assert.match(await refusal(() => preview('https://sheet.example.com/nothing.csv')), /404/);
  // Links refused before anything is fetched.
  const fetched = server.requests.length;
  assert.equal(await refusal(() => preview('http://sheet.example.com/a.csv')), 'Only https:// links work here.');
  assert.match(await refusal(() => preview('https://192.168.0.2/a.csv')), /private network/);
  assert.match(await refusal(() => preview('https://docs.google.com.attacker.net/spreadsheets/d/abcdefghijklmnop/edit')), /only looks like Google Sheets/);
  assert.match(await refusal(() => preview('https://user:secret@sheet.example.com/a.csv')), /user name and password/);
  assert.equal(server.requests.length, fetched, 'a refused link is never fetched');
  // Last: a server that never finishes its reply ends at the 15 s deadline.
  assert.match(await refusal(() => preview('https://sheet.example.com/slow.csv')), /15 s|15 seconds|took too long/);
});

test('a failed refresh keeps the rows and marks them stale; Studio shows the saved copy and leaves fetching to Desktop', realOnly, async (context) => {
  let up = true;
  const server = await startSheetServer(context, (_request, response) => {
    if (!up) {
      response.writeHead(503);
      response.end();
      return;
    }
    response.writeHead(200, { 'content-type': 'text/csv' });
    response.end(LOCATIONS);
  });
  const projectPath = project(context);
  const desktop = serviceOf(projectPath, sheetFetch(server.port));
  const spec = { ...SPEC, link: 'https://sheet.example.com/locations.csv' } as const;
  await desktop.sheetRead({ kind: 'preview', preview: { link: spec.link, fetch: 'again', delimiter: 'detect', header: 'first-row' } });
  const plan = parseSourcePlan(await desktop.sourcePlan({ kind: 'add-sheet', spec }));
  assert.ok(plan.kind === 'plan');
  await desktop.sheetEdit({ kind: 'add', spec, revision: plan.revision });
  up = false;
  assert.match(await refusal(() => desktop.sheetEdit({ kind: 'refresh', collection: 'locations' })), /503/);
  const status = parseSheetStatus(await desktop.sheetRead({ kind: 'status', collection: 'locations' }));
  assert.ok(status.failedAtMs !== undefined && status.fetchedAtMs !== undefined && status.failedAtMs >= status.fetchedAtMs, 'the rows are stale');
  assert.equal(parseRemoteDocumentList(await desktop.documents('locations')).documents.length, 2, 'the rows shown stay');

  // Studio: no fetcher. It lists the saved copy (its cache folder is this computer's own, so it is removed here).
  fs.rmSync(path.join(projectPath, '.stacki'), { recursive: true, force: true });
  const studio = serviceOf(projectPath, undefined);
  assert.deepEqual(
    parseRemoteDocumentList(await studio.documents('locations')).documents.map((document) => document.title),
    ['london', 'paris'],
  );
  const studioStatus = parseSheetStatus(await studio.sheetRead({ kind: 'status', collection: 'locations' }));
  assert.equal(studioStatus.refresh, 'desktop');
  assert.equal(studioStatus.fetchedAtMs, undefined);
  assert.match(await refusal(() => studio.sheetEdit({ kind: 'refresh', collection: 'locations' })), /Stacki Desktop/);
  assert.match(
    await refusal(() => studio.sheetRead({ kind: 'preview', preview: { link: spec.link, fetch: 'again', delimiter: 'detect', header: 'first-row' } })),
    /Stacki Desktop/,
  );
});
