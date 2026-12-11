// Goal: a robots.txt endpoint in the shape Astro's starters write is edited in place, in the fewest strings, and
// the edited code serves exactly the file the change means; every other shape is the site's own code, shown
// read-only and never rewritten.
// Method: the starter route (copied from a real site) and variants of it are read without running anything; each
// visual change is planned and its new code is read back, its output compared with the change applied to a plain
// file, and the text around the edited strings compared byte for byte. The service is then driven on temporary
// projects for permissions, dry runs and undo.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readRobotsRoute, routeOutput, quoted } from '#dist/electron/project/seo/robotsRoute.js';
import { routeChange } from '#dist/electron/project/seo/robotsRouteChange.js';
import { SeoService } from '#dist/electron/project/seo/seoService.js';
import { parseSeoChanged, parseSeoChangeRequest, parseSeoState } from '#dist/shared/properties/seo/seoContract.js';
import type { SeoChanged, SeoResult } from '#dist/shared/properties/seo/seoContract.js';
import type { RobotsEdit } from '#dist/shared/properties/seo/robots/robotsEdits.js';
import { parseRobots, printRobots } from '#dist/shared/properties/seo/robots/robotsDocument.js';
import { applyRobotsEdit } from '#dist/shared/properties/seo/robots/robotsEdits.js';
import { projectContents, seoProject } from '../../../helpers/seoProject.ts';

const SITE = 'https://example.com';

// The route most of the owner's sites carry, byte for byte.
const STARTER = `import type { APIRoute } from "astro";

export const GET: APIRoute = ({ site }) => {
  const lines = ["User-agent: *", "Allow: /"];

  if (site) {
    lines.push("", \`Sitemap: \${new URL("sitemap-index.xml", site).href}\`);
  }

  return new Response(\`\${lines.join("\\n")}\\n\`, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
`;

const STARTER_OUTPUT = 'User-agent: *\nAllow: /\n\nSitemap: https://example.com/sitemap-index.xml\n';

// A site's own code: rules made by a function. Never recognised, never rewritten.
const FLATMAP = `import type { APIRoute } from "astro";

export const GET: APIRoute = ({ site }) => {
  const agents = ["GPTBot", "ClaudeBot"];
  const groups = [...agents, "*"].flatMap((agent) => [\`User-agent: \${agent}\`, "Allow: /", ""]);
  const lines = groups.slice(0, -1);

  if (site) {
    lines.push("", \`Sitemap: \${new URL("sitemap-index.xml", site).href}\`);
  }

  return new Response(\`\${lines.join("\\n")}\\n\`, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
`;

const BODY_JOIN = `import type { APIRoute } from 'astro';

export const prerender = true;

export const GET: APIRoute = ({ site }) => {
  const sitemap = new URL('/sitemap-index.xml', site);
  const body = [\`User-agent: *\`, \`Allow: /\`, \`\`, \`Sitemap: \${sitemap.href}\`, \`\`].join('\\n');

  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
`;

const ENVIRONMENT = STARTER.replace('if (site) {', 'if (import.meta.env.PROD) {');

function intended(text: string, edit: RobotsEdit): string {
  const next = applyRobotsEdit(parseRobots(text), edit);
  assert.ok(next.ok);
  return printRobots(next.value);
}

// The change's new code: recognised, serving exactly the intended file, and different only inside `lines`.
function changed(source: string, edit: RobotsEdit, site: string | undefined = SITE): string {
  const before = readRobotsRoute(source);
  assert.ok(before !== undefined, 'the route is recognised');
  const after = routeChange(source, site, edit);
  assert.ok(after !== undefined, 'the change can be made');
  const route = readRobotsRoute(after);
  assert.ok(route !== undefined, 'the new code is still recognised');
  assert.equal(routeOutput(route, site), intended(routeOutput(before, site), edit));
  return after;
}

test('the starter route is read without running it, and serves what Astro would', () => {
  const route = readRobotsRoute(STARTER);
  assert.ok(route !== undefined);
  assert.equal(routeOutput(route, SITE), STARTER_OUTPUT);
  assert.equal(routeOutput(route, undefined), 'User-agent: *\nAllow: /\n');
  assert.equal(route.line, 4);
  // A site with a folder resolves the relative path inside it, as new URL does.
  assert.equal(routeOutput(route, 'https://example.com/docs/'), 'User-agent: *\nAllow: /\n\nSitemap: https://example.com/docs/sitemap-index.xml\n');
});

test('variants of the starter are recognised', () => {
  const variants = [
    STARTER.replaceAll('"', "'"),
    STARTER.replace('export const GET: APIRoute = ({ site }) => {', 'export const prerender = true;\n\nexport async function GET({ site }) {').replace(
      '\n};\n',
      '\n}\n',
    ),
    STARTER.replace('const lines = ["User-agent: *", "Allow: /"];', 'const lines = [\n    // Everyone.\n    `User-agent: *`,\n    "Allow: /",\n  ];'),
    STARTER.replace('`${lines.join("\\n")}\\n`', 'lines.join("\\n") + "\\n"'),
    STARTER.replace('`${lines.join("\\n")}\\n`', 'lines.join("\\n")'),
    STARTER.replace('  if (site) {', '  lines.push("Disallow: /demo/");\n\n  if (site) {'),
    STARTER.replace(
      '    lines.push("", `Sitemap: ${new URL("sitemap-index.xml", site).href}`);\n',
      '    lines.push("", `Sitemap: ${new URL("sitemap-index.xml", site).href}`);\n    lines.push("", `# Docs for LLMs: ${new URL("llms.txt", site).href}`);\n',
    ),
  ];
  for (const variant of variants) {
    assert.ok(readRobotsRoute(variant) !== undefined, variant);
  }
  const marketing = readRobotsRoute(variants[6] ?? '');
  assert.ok(marketing !== undefined);
  assert.equal(routeOutput(marketing, SITE), `${STARTER_OUTPUT}\n# Docs for LLMs: https://example.com/llms.txt\n`);
});

test('anything else is the site’s own code', () => {
  for (const source of [
    FLATMAP,
    BODY_JOIN,
    ENVIRONMENT,
    STARTER.replace('import type { APIRoute } from "astro";', 'import { rules } from "../rules";'),
    STARTER.replace('"Allow: /"]', '"Allow: /", ...extra]'),
    STARTER.replace('"Allow: /"]', '`Allow: ${path}`]'),
    STARTER.replace('new URL("sitemap-index.xml", site)', 'new URL(file, site)'),
    STARTER.replace('  return new', '  console.log(lines);\n  return new'),
    STARTER.replace('lines.join("\\n")', 'lines.join("\\r\\n")'),
    STARTER.replace('"Allow: /"', '"Allow: /\\nDisallow: /x"'),
    STARTER.replace('({ site })', '({ site, request })'),
    `${STARTER}\nconsole.log("side effect");\n`,
  ]) {
    assert.equal(readRobotsRoute(source), undefined, source);
  }
  // Each is left alone: no change can be planned for it.
  assert.equal(routeChange(FLATMAP, SITE, { op: 'access', agents: ['GPTBot'], access: 'block' }), undefined);
});

test('round trips on the starter: only the list changes, in its own style', () => {
  const blocked = changed(STARTER, { op: 'access', agents: ['GPTBot'], access: 'block' });
  assert.equal(
    blocked,
    STARTER.replace('const lines = ["User-agent: *", "Allow: /"];', 'const lines = ["User-agent: *", "Allow: /", "", "User-agent: GPTBot", "Disallow: /"];'),
  );
  // Same as everyone takes the crawler's own block out again: the original bytes come back.
  assert.equal(changed(blocked, { op: 'access', agents: ['GPTBot'], access: 'default' }), STARTER);
  // A rule for everyone, then the same rule turned around.
  const disallowed = changed(STARTER, { op: 'add-rule', group: 0, kind: 'disallow', path: '/private/' });
  assert.ok(disallowed.includes('const lines = ["User-agent: *", "Allow: /", "Disallow: /private/"];'));
  const flipped = changed(STARTER, { op: 'set-rule', line: 1, kind: 'disallow', path: '/' });
  assert.equal(flipped, STARTER.replace('"Allow: /"]', '"Disallow: /"]'));
  assert.equal(changed(flipped, { op: 'set-rule', line: 1, kind: 'allow', path: '/' }), STARTER);
});

test('the sitemap address: a new path keeps its quotes, removing it takes the block, adding goes in the list', () => {
  const moved = changed(STARTER, { op: 'set-sitemap', line: 3, url: 'https://example.com/sitemap.xml' });
  assert.equal(moved, STARTER.replace('new URL("sitemap-index.xml", site)', 'new URL("sitemap.xml", site)'));
  const elsewhere = changed(STARTER, { op: 'set-sitemap', line: 3, url: 'https://cdn.example.org/map.xml' });
  assert.ok(elsewhere.includes('new URL("https://cdn.example.org/map.xml", site)'));
  const removed = changed(STARTER, { op: 'remove-sitemap', line: 3 });
  assert.equal(removed, STARTER.replace('\n  if (site) {\n    lines.push("", `Sitemap: ${new URL("sitemap-index.xml", site).href}`);\n  }\n', ''));
  const added = changed(removed, { op: 'add-sitemap', url: 'https://example.com/sitemap-index.xml' });
  assert.ok(added.includes('const lines = ["User-agent: *", "Allow: /", "", "Sitemap: https://example.com/sitemap-index.xml"];'));
  // A block that also adds the site's own lines is not taken out.
  const withDocs = STARTER.replace(
    '    lines.push("", `Sitemap: ${new URL("sitemap-index.xml", site).href}`);\n',
    '    lines.push("", `Sitemap: ${new URL("sitemap-index.xml", site).href}`, `# Docs: ${new URL("llms.txt", site).href}`);\n',
  );
  assert.equal(routeChange(withDocs, SITE, { op: 'remove-sitemap', line: 3 }), undefined);
});

test('a multi-line list keeps its comments, indentation and trailing comma', () => {
  const source = STARTER.replace(
    'const lines = ["User-agent: *", "Allow: /"];',
    "const lines = [\n    // Everyone may crawl.\n    'User-agent: *',\n    'Allow: /',\n  ];",
  );
  const after = changed(source, { op: 'add-rule', group: 0, kind: 'disallow', path: '/admin/' });
  assert.equal(after, source.replace("    'Allow: /',\n", "    'Allow: /',\n    'Disallow: /admin/',\n"));
});

test('hostile values are escaped and read back as the same text', () => {
  const values = ['/x"); evil(); ("', "/it's", '/a`b', '/${process.exit()}', '/back\\slash', '/日本'];
  for (const quote of ['"', "'", '`'] as const) {
    for (const value of values) {
      const literal = quoted(value, quote);
      const route = readRobotsRoute(STARTER.replace('"Allow: /"', literal));
      assert.ok(route !== undefined, literal);
      assert.equal(route.arrayLines[1], value);
    }
  }
  for (const path of ['/x"); require("fs"); ("', '/${globalThis}`']) {
    const after = changed(STARTER, { op: 'add-rule', group: 0, kind: 'disallow', path });
    assert.ok(!after.includes('require("fs");\n'));
  }
});

test('refused: nothing is written when the code would not serve the intended file', () => {
  // A rule inside the site's own `if (site)` block is not the list's to change.
  const pushed = STARTER.replace('  if (site) {', '  lines.push("Disallow: /demo/");\n\n  if (site) {');
  assert.equal(routeChange(pushed, SITE, { op: 'set-rule', line: 2, kind: 'allow', path: '/demo/' }), undefined);
  // A stale line number.
  assert.equal(routeChange(STARTER, SITE, { op: 'remove-rule', line: 40 }), undefined);
  // Unchanged meaning, unchanged code.
  assert.equal(routeChange(STARTER, SITE, { op: 'access', agents: ['*'], access: 'allow' }), STARTER);
});

test('a list of thousands of rules is read whole', () => {
  const many = Array.from({ length: 6_000 }, (_line, index) => `"Disallow: /p${index}"`).join(', ');
  const read = readRobotsRoute(STARTER.replace('"Allow: /"]', `"Allow: /", ${many}]`));
  assert.ok(read !== undefined);
  assert.equal(read.arrayLines.at(-1), 'Disallow: /p5999', 'the last rule is there');
});

// ---------------------------------------------------------------------------
// Through the service
// ---------------------------------------------------------------------------

const CONFIG = `import { defineConfig } from 'astro/config';\nexport default defineConfig({ site: '${SITE}' });\n`;

function value(result: SeoResult<SeoChanged>): SeoChanged {
  assert.ok(result.ok, result.ok ? '' : result.error.code);
  // Every reply passes the screens' parser.
  parseSeoChanged(JSON.parse(JSON.stringify(result.value)));
  return result.value;
}

test('the service edits the route with code permission, answers a dry run, and undoes to the same bytes', async () => {
  const root = seoProject({ 'astro.config.mjs': CONFIG, 'src/pages/robots.txt.ts': STARTER, 'src/pages/index.astro': '<h1>Home</h1>\n' });
  const service = new SeoService({ canSave: () => true });
  const state = service.read(root, { target: 'robots', file: undefined });
  parseSeoState(JSON.parse(JSON.stringify(state)));
  assert.equal(state.target, 'robots');
  assert.ok(state.target === 'robots' && state.view.kind === 'file');
  assert.deepEqual(state.view, { kind: 'file', file: 'src/pages/robots.txt.ts', text: STARTER_OUTPUT, editing: 'route', line: 4 });
  const edit: RobotsEdit = { op: 'access', agents: ['GPTBot'], access: 'block' };
  const before = projectContents(root);
  const refused = await service.change(root, { target: 'robots', revision: state.revision, file: undefined, dryRun: false, edit }, { code: false });
  assert.ok(!refused.ok && refused.error.code === 'needs-code');
  const dry = await service.change(root, { target: 'robots', revision: state.revision, file: undefined, dryRun: true, edit }, { code: false });
  assert.ok(!dry.ok && dry.error.code === 'needs-code');
  const planned = value(await service.change(root, { target: 'robots', revision: state.revision, file: undefined, dryRun: true, edit }, { code: true }));
  assert.deepEqual(projectContents(root), before, 'a dry run writes nothing');
  assert.equal(planned.undo, undefined);
  assert.equal(planned.planned?.file, 'src/pages/robots.txt.ts');
  assert.equal(planned.planned?.before, STARTER);
  const written = value(await service.change(root, { target: 'robots', revision: state.revision, file: undefined, dryRun: false, edit }, { code: true }));
  assert.equal(projectContents(root)['src/pages/robots.txt.ts'], planned.planned?.after);
  assert.ok(written.state.target === 'robots' && written.state.view.kind === 'file');
  assert.equal(written.state.view.text, `User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n\nSitemap: ${SITE}/sitemap-index.xml\n`);
  value(await service.revert(root, { token: written.undo ?? '', direction: 'undo' }, { code: true }));
  assert.deepEqual(projectContents(root), before, 'undo restores the original bytes');
});

test('an unrecognised route stays read-only, says why, and is never written', async () => {
  const root = seoProject({ 'astro.config.mjs': CONFIG, 'src/pages/robots.txt.ts': FLATMAP });
  const service = new SeoService({ canSave: () => true });
  const state = service.read(root, { target: 'robots', file: undefined });
  assert.ok(state.target === 'robots' && state.view.kind === 'generated');
  assert.equal(state.view.readOnly, 'route-code');
  const before = projectContents(root);
  const result = await service.change(
    root,
    { target: 'robots', revision: state.revision, file: undefined, dryRun: false, edit: { op: 'access', agents: ['GPTBot'], access: 'block' } },
    { code: true },
  );
  assert.ok(!result.ok);
  assert.deepEqual(projectContents(root), before);
});

test('the contract: dry runs, routes and read-only reasons are parsed, and wrong shapes refused', () => {
  const request = { target: 'robots', revision: 'a'.repeat(64), edit: { op: 'remove-rule', line: 1 } };
  assert.equal(parseSeoChangeRequest({ ...request, dryRun: true }).dryRun, true);
  assert.throws(() => parseSeoChangeRequest(request));
  assert.throws(() => parseSeoChangeRequest({ ...request, dryRun: 'yes' }));
  assert.deepEqual(parseSeoChangeRequest({ ...request, dryRun: false, edit: { op: 'set-sitemap', line: 3, url: 'https://a.test/s.xml' } }).edit, {
    op: 'set-sitemap',
    line: 3,
    url: 'https://a.test/s.xml',
  });
  const root = seoProject({ 'public/robots.txt': 'User-agent: *\n' });
  const state = new SeoService({ canSave: () => true }).read(root, { target: 'robots', file: undefined });
  const withView = (view: unknown): unknown => JSON.parse(JSON.stringify({ ...state, view }));
  const plain = { kind: 'file', file: 'public/robots.txt', text: 'x', editing: 'plain' };
  parseSeoState(withView(plain));
  parseSeoState(withView({ ...plain, file: 'src/pages/robots.txt.ts', editing: 'route', line: 4 }));
  parseSeoState(withView({ kind: 'generated', from: 'none', readOnly: 'route-code' }));
  for (const bad of [
    { ...plain, editing: 'other' },
    { ...plain, line: 3 },
    { ...plain, editing: 'route' },
    { ...plain, editing: 'route', line: 0 },
    { ...plain, editing: 'route', line: 1.5 },
    { kind: 'generated', from: 'none' },
    { kind: 'generated', from: 'none', readOnly: 'mystery' },
  ]) {
    assert.throws(() => parseSeoState(withView(bad)), JSON.stringify(bad));
  }
  const changedReply = { state, undo: undefined, planned: { file: 'src/pages/robots.txt.ts', before: 'a', after: 'b' } };
  assert.equal(parseSeoChanged(changedReply).planned?.after, 'b');
  assert.throws(() => parseSeoChanged({ ...changedReply, planned: { file: '../x', before: 'a', after: 'b' } }));
  assert.throws(() => parseSeoChanged({ ...changedReply, planned: { file: 'a.ts', before: 'a' } }));
});
