// Goal: the Settings panel's reading of `{...spread}` (shared with Desktop,
// src/editor/spread) agrees with what Astro really renders: which write wins on
// a component, a dynamic tag and a plain element, and what a spread never does.
// Method: a small page writing spreads in each order is built by the Astro this
// package ships. Components print the props they received as JSON; elements are
// read from the HTML as a browser reads it, keeping an attribute's first copy.
// Each case's `title` is compared with what readSpreads says reaches it.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { readSpreads } from '../vendor/stacki/src/editor/spread/spreadFields';
import { parsePage } from '../src/features/source/source';
import { removeFolder } from '../../test/helpers/removeFolder';

const run = promisify(execFile);
const modules = fileURLToPath(new URL('../node_modules', import.meta.url));

const FRONTMATTER = `const a = { title: "a", class: "from-a" };
const b = { title: "b" };
const gone = { title: undefined };`;

// Each tag has an id, and writes `title` in one order or another.
const TAGS = [
  '<Echo id="c1" title="own" {...a} />',
  '<Echo id="c2" {...a} title="own" />',
  '<Echo id="c3" {...a} {...b} />',
  '<Echo id="c4" {...b} {...a} />',
  '<Echo id="c5" {...a} title="own" {...b} />',
  '<Echo id="c6" title="own" {...gone} />',
  '<Echo id="c7" title="own" {...(false && b)} />',
  '<Tag id="d1" title="own" {...a}></Tag>',
  '<Tag id="d2" {...a} title="own"></Tag>',
  '<div id="e1" title="own" {...b}></div>',
  '<div id="e2" {...b} title="own"></div>',
  '<div id="e3" {...a} {...b}></div>',
  '<div id="e4" {...gone} title="own"></div>',
];

const ECHO = `---
const { id, ...props } = Astro.props;
---
<echo data-of={id} data-title={String(props.title)}><slot name="side">empty</slot><slot /></echo>
`;

test('what the panel says a spread passes is what an Astro build renders', { timeout: 120_000 }, async (context) => {
  const root = await mkdtemp(join(tmpdir(), 'stacki-spread-'));
  context.after(() => removeFolder(root));
  await mkdir(join(root, 'src/pages'), { recursive: true });
  await symlink(modules, join(root, 'node_modules'), 'dir');
  await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n');
  await writeFile(join(root, 'src/Echo.astro'), ECHO);
  const page = `---\nimport Echo from '../Echo.astro';\nconst Tag = "section";\n${FRONTMATTER}\n---\n${TAGS.join('\n')}\n<Echo id="slot"><i {...{ slot: "side" }}>kept</i></Echo>\n`;
  await writeFile(join(root, 'src/pages/index.astro'), page);
  await run(process.execPath, [join(modules, 'astro/bin/astro.mjs'), 'build'], {
    cwd: root,
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
  });
  const html = await readFile(join(root, 'dist/index.html'), 'utf8');

  const parsed = parsePage(page);
  assert.ok(parsed.editable);
  for (const node of parsed.model.nodes) {
    if (node.kind !== 'element' && node.kind !== 'component') {
      continue;
    }
    const id = node.props?.['id'];
    if (id?.type !== 'string' || id.value === 'slot') {
      continue;
    }
    const rendered = id.value.startsWith('c')
      ? new RegExp(`data-of="${id.value}" data-title="([^"]*)"`).exec(html)?.[1]
      : // The browser keeps the first copy of a repeated attribute.
        / title="([^"]*)"/.exec(new RegExp(`<(?:div|section) id="${id.value}"([^>]*)>`).exec(html)?.[1] ?? '')?.[1];
    // `Tag` is a variable naming an element, which the page model calls dynamic.
    const dynamic = node.name === 'Tag';
    const reading = readSpreads({ ...node, dynamicTag: dynamic }, () => ({ frontmatter: FRONTMATTER })).field('title');
    const written = node.props?.['title'];
    const own = written?.type === 'string' ? written.value : undefined;
    const said = reading.field.kind === 'filled' && reading.field.value.kind === 'primitive' ? String(reading.field.value.value) : own;
    assert.equal(said, rendered, `${id.value}: ${reading.field.kind}`);
  }
  // The named slot shows its fallback and the child stays in the default one.
  assert.match(html, /data-of="slot"[^>]*>empty\s*<i slot="side">kept<\/i>/);
});
