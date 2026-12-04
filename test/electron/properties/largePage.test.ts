// Goal: every property edit works on a page of any size (AGENTS.md rule 11).
// Before 1.4.25 the template walks read pages through @astrojs/compiler 4's
// synchronous parse, whose WebAssembly heap ran out between about 130 and 300
// kilobytes of template: on a 300 KB page the fourth walk in one process failed
// (read as a syntax error), on a 1 MB page every walk did, and the exhausted Go
// runtime then threw "Go program has already exited" from a timer, an uncaught
// error in Electron's main process. The walks now read pages through Stacki's
// own template reader (electron/parse/astroTemplateTree.ts).
// Method: a Lumos-style page (sections, wrappers, headings with wide UTF-8
// text, components with quoted, expression, template-literal and spread props,
// a loop, a conditional, a slot fragment, comments) is generated at 300 KB and
// 1 MB into a temporary project, never the owner's. Each size goes through
// every operation that used the compiler, each checked for its exact effect:
// renaming a prop and an option on every instance, finding a prop's reads,
// listing the instances that pass a prop (the variant rule check), planning a
// prop's removal across the project, and planning a component's removal. The
// paths that never used it are run too, as the page goes through them in the
// app: reading the page and inserting a node through the real main-process
// handlers, and marking the canvas preview's copy, which Astro 7's own
// compiler (@astrojs/compiler-rs) must then compile. Each operation's time is
// printed (SCALE lines); after all of them, a wait longer than the Go
// runtime's timers shows that nothing throws late.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { performance } from 'node:perf_hooks';
import { transform } from '@astrojs/compiler-rs';
import { waitForSteady } from '../../helpers/waitFor.js';
import { planComponentReferences } from '#dist/electron/handlers/componentRemovalPlan.js';
import { markSourceFile } from '#dist/electron/previewServer/previewMarkers.js';
import { propertyReadLines } from '#dist/electron/properties/propertyReads.js';
import { planPropertyRemoval } from '#dist/electron/properties/propertyRemoval.js';
import { renameComponentOptionValues, renameComponentReferences } from '#dist/electron/properties/propertyRename.js';
import { instancesPassing } from '#dist/electron/properties/variantInstances.js';
import { parsePageDiskRead, parsePageEditResult } from '#dist/shared/ipc/pageSave.js';
import type { PageNode } from '#dist/shared/page/pageNode.js';
import { mainHarness } from '../../helpers/mainHarness.ts';

const KILOBYTE = 1024;
const SIZES_KB = [300, 1024] as const;
const CARD = new Set(['Card']);
// Per section: two Card tags at the top and one in the loop body, one Button.
const CARDS_PER_SECTION = 3;
// Longer than the Go runtime's scheduled timers took to throw after an exhausted heap (about a second): 31 equal
// polls of 50 ms, the uncaught errors watched the whole time.
const LATE_ERROR_POLL_COUNT = 31;

const CARD_SOURCE = [
  '---',
  'interface Props {',
  '  title: string;',
  "  tone?: 'warm' | 'cool';",
  "  variant?: 'primary' | 'secondary';",
  '}',
  "const { title, tone = 'warm', variant = 'primary' } = Astro.props;",
  '---',
  '<article class:list={["card", tone, variant]}><h3>{title}</h3><slot name="icon" /><slot /></article>',
  '',
].join('\n');

function section(index: number): string {
  return [
    `  <section class="section_hero u-theme-dark" data-index="${index}">`,
    '    <div class="padding-global">',
    '      <div class="container-large">',
    `        <h2 class="u-text-style-h2">Größe ${index} 🎈 heading</h2>`,
    `        <p class="u-text-style-main">Body copy for section ${index}, with an apostrophe's text.</p>`,
    `        <Card title="Card ${index}" tone="warm" variant={"primary"} />`,
    `        <Card title={\`T ${index}\`} tone={show ? "warm" : "cool"} {...{ tone: "warm" }} />`,
    '        {items.map((item) => (',
    '          <Card title={item.title} tone="warm"><Fragment slot="icon"><span>★</span></Fragment></Card>',
    '        ))}',
    `        {show && <span class="u-badge">New ${index}</span>}`,
    `        <Button href="/x">Go ${index}</Button>`,
    `        <!-- comment ${index} -->`,
    '      </div>',
    '    </div>',
    '  </section>',
  ].join('\n');
}

function lumosPage(bytes: number): { readonly source: string; readonly sections: number } {
  const head = [
    '---',
    "import Layout from '../layouts/Layout.astro';",
    "import Card from '../components/Card.astro';",
    "import Button from '../components/Button.astro';",
    "const items = [{ title: 'One' }];",
    'const show = true;',
    '---',
    '<Layout title="Home">',
    '',
  ].join('\n');
  const parts = [head];
  let length = head.length;
  let sections = 0;
  for (; length < bytes; sections += 1) {
    const next = `${section(sections)}\n`;
    parts.push(next);
    length += next.length;
  }
  parts.push('</Layout>\n');
  return { source: parts.join(''), sections };
}

function project(page: string): { readonly root: string; readonly pageFile: string; readonly cardFile: string; readonly buttonFile: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-large-page-'));
  const write = (relative: string, text: string) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return file;
  };
  write('package.json', '{"dependencies":{"astro":"*"}}');
  write('src/layouts/Layout.astro', '---\nconst { title } = Astro.props;\n---\n<html><head><title>{title}</title></head><body><slot /></body></html>\n');
  const buttonFile = write('src/components/Button.astro', '---\nconst { href } = Astro.props;\n---\n<a href={href}><slot /></a>\n');
  const cardFile = write('src/components/Card.astro', CARD_SOURCE);
  const pageFile = write('src/pages/index.astro', page);
  return { root, pageFile, cardFile, buttonFile };
}

function value<T>(result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: { readonly message: string } }): T {
  if (!result.ok) {
    assert.fail(`expected a value, got: ${result.error.message}`);
  }
  return result.value;
}

function count(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

function timed<T>(label: string, kilobytes: number, operation: () => T): T {
  const started = performance.now();
  const result = operation();
  console.log(`SCALE largePage ${label} size=${kilobytes}KB ms=${Math.round(performance.now() - started)}`);
  return result;
}

for (const kilobytes of SIZES_KB) {
  test(`a ${kilobytes} KB page goes through every property edit`, async (context) => {
    const { source, sections } = lumosPage(kilobytes * KILOBYTE);
    assert.ok(source.length >= kilobytes * KILOBYTE, `the page is ${source.length} characters`);
    const files = project(source);
    context.after(() => fs.rmSync(files.root, { recursive: true, force: true }));
    const cards = sections * CARDS_PER_SECTION;

    const renamed = value(timed('rename', kilobytes, () => renameComponentReferences(source, CARD, { from: 'tone', to: 'mood' }, 'consumer')));
    assert.equal(count(renamed, ' mood='), cards, 'every attribute instance is renamed');
    assert.equal(count(renamed, '{ mood: "warm" }'), sections, 'and every literal spread');
    assert.equal(count(renamed, 'tone'), 0, 'no instance keeps the old name');
    assert.equal(renamed.length, source.length, 'a name of the same length leaves the length as it was');

    const options = value(timed('option rename', kilobytes, () => renameComponentOptionValues(source, CARD, 'tone', [{ from: '"warm"', to: '"hot"' }])));
    // Quoted, conditional and spread values: four per section.
    assert.equal(count(options, '"hot"'), 4 * sections, 'every option value is renamed');
    assert.equal(options.length, source.length - 4 * sections, 'only the option values change');

    const reads = value(timed('reads', kilobytes, () => propertyReadLines(source, { local: 'show', name: 'show', holders: new Set<string>() })));
    // The declaration's line, then two reads per section.
    assert.equal(reads.length, 1 + 2 * sections, 'every read of the prop is listed by line');

    const passing = value(timed('variant instances', kilobytes, () => instancesPassing(source, CARD, 'tone')));
    // The spread-only instance passes tone as an attribute too, so every Card counts.
    assert.equal(passing.length, cards, 'every instance passing the prop is listed');
    assert.deepEqual(passing[0]?.attributes.get('tone'), { kind: 'literal', value: 'warm' });

    const removal = value(
      timed('prop removal', kilobytes, () => planPropertyRemoval({ projectPath: files.root, file: files.cardFile, source: CARD_SOURCE }, 'tone')),
    );
    const pageChange = removal.changes.find((change) => change.file === files.pageFile);
    assert.ok(pageChange !== undefined, 'the page is planned');
    assert.equal(count(pageChange.after, 'tone'), 0, 'every instance and spread drops the prop');
    assert.equal(count(pageChange.after, '<Card '), cards, 'every instance stays');

    const componentRemoval = value(timed('component removal', kilobytes, () => planComponentReferences(files.root, [files.buttonFile])));
    const instances = componentRemoval.instances.find((entry) => entry.path === 'src/pages/index.astro');
    assert.equal(instances?.count, sections, 'every Button is found');
    assert.deepEqual(componentRemoval.reviews, [], 'none needs a person to look');
    const pageText = componentRemoval.texts.find((entry) => entry.file === files.pageFile);
    assert.equal(count(pageText?.after ?? '', 'Button'), 0, 'every instance and the import are planned out');
    assert.equal(count(pageText?.after ?? '', '<Card '), cards, 'everything else stays');

    const marked = timed('preview marking', kilobytes, () => markSourceFile(files.pageFile, [files.root]));
    assert.ok(marked !== undefined, 'the page is marked for the canvas');
    assert.ok(marked.code.includes(`data-index="${sections - 1}"`), 'the whole page is in the marked copy');
    const compiled = await timed('preview compile (compiler-rs)', kilobytes, () => transform(marked.code, { filename: files.pageFile }));
    assert.deepEqual(
      compiled.diagnostics.filter((entry) => entry.severity === 'error'),
      [],
      'Astro 7 compiles the marked copy',
    );

    // Nothing throws after the operations return, as the exhausted Go runtime did: every uncaught error from here on is
    // collected, and the list must stay empty for the span the runtime's timers took.
    const late: string[] = [];
    const collect = (error: unknown): void => {
      late.push(String(error));
    };
    process.on('uncaughtException', collect);
    try {
      await insertThroughMain(files.root, files.pageFile, kilobytes);
      const thrown: unknown = await waitForSteady({
        what: 'no uncaught error after the operations',
        read: () => [...late],
        until: () => true,
        steadyPollCount: LATE_ERROR_POLL_COUNT,
      });
      assert.deepEqual(thrown, [], 'nothing throws late');
    } finally {
      process.off('uncaughtException', collect);
    }
  });
}

// Reads the page and inserts a paragraph before its first section, through the real page handlers.
async function insertThroughMain(root: string, pageFile: string, kilobytes: number): Promise<void> {
  fs.mkdirSync(path.join(root, 'user'), { recursive: true });
  const harness = mainHarness(path.join(root, 'user'));
  try {
    const sourceFile = path.join(root, 'src/pages/snippet.astro');
    fs.writeFileSync(sourceFile, '<p class="added">Added</p>\n');
    const snippet = parsePageDiskRead(await harness.invoke('page:read', sourceFile));
    assert.ok(snippet.editable, 'the snippet parses');
    const node = snippet.model.nodes[0];
    assert.ok(node !== undefined, 'the snippet holds a node');
    const before = timed('page read', kilobytes, () => harness.invoke('page:read', pageFile));
    const read = parsePageDiskRead(await before);
    assert.ok(read.editable, 'the page opens editable');
    const index = read.model.nodes.findIndex((entry) => entry.kind === 'component');
    const layout = read.model.nodes[index];
    assert.ok(layout !== undefined && layout.kind === 'component', 'the page holds its layout');
    const sections: readonly PageNode[] = layout.children ?? [];
    const sectionIndex = sections.findIndex((entry) => entry.kind === 'element');
    const first = sections[sectionIndex];
    assert.ok(first !== undefined, 'the layout holds a section');
    assert.ok(first.start !== undefined && first.end !== undefined, 'the section has its span');
    const original = fs.readFileSync(pageFile, 'utf8');
    const started = performance.now();
    const result = parsePageEditResult(
      await harness.invoke('page:edit', {
        pagePath: pageFile,
        authoredChecksum: read.checksum,
        edit: {
          tag: 'insert-node',
          target: { path: [index, sectionIndex], kind: first.kind, span: { start: first.start, end: first.end } },
          placement: 'before',
          content: { tag: 'nodes', nodes: [node] },
        },
      }),
    );
    console.log(`SCALE largePage insert size=${kilobytes}KB ms=${Math.round(performance.now() - started)}`);
    assert.ok(result.ok, `the insertion applies: ${JSON.stringify(result).slice(0, 300)}`);
    const written = fs.readFileSync(pageFile, 'utf8');
    assert.equal(count(written, '<p class="added">Added</p>'), 1, 'the node is inserted once');
    assert.equal(written.replace(/[ \t]*<p class="added">Added<\/p>\r?\n/, ''), original, 'every other byte is the page’s own');
  } finally {
    harness.dispose();
  }
}
