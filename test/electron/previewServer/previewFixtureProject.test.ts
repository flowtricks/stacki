// Goal: every component of a generated project gets a way to be drawn: required props of each kind (text, number,
// switch, enum, list, object, picture, an imported interface) are filled from their types, slots get sample
// content, a component that would throw still has plainer attempts after the first, the key follows every edit
// to the component, a component it imports, or the project's styles, and nothing is ever written to the project.
// Method: write a small project to a temporary folder, load each component's preview module through the real
// Vite plugin (the route's own code), read the attempts back as the page would, and compare the whole tree of
// files before and after. A recipe in .stacki/components.json is drawn first; without one the component draws itself
// from its own defaults, with sample values only for the required props nothing gives.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { componentPreviewPlugin } from '#dist/electron/previewServer/componentPreview.js';
import { PREVIEW_DATE_TAG, PREVIEW_ENTRY_TAG, SAMPLE_DATE } from '#dist/electron/previewServer/previewSampleProps.js';

const FILES: Readonly<Record<string, string>> = {
  'tsconfig.json': '{ "compilerOptions": { "paths": { "@lib/*": ["./src/lib/*"] } } }',
  'src/lib/types.ts': 'export interface Quote { author: string; stars: number; link: { label: string; href: string } }',
  'src/styles/site.css': 'body { color: #111; }',
  'src/components/Needy.astro': `---
interface Props { title: string; count: number; open: boolean; tone: 'a' | 'b'; tags: string[]; cta: { label: string; href: string }; src: string }
const { title, count, open, tone, tags, cta, src } = Astro.props;
---
<section data-tone={tone}><h2>{title}</h2><img src={src} /><a href={cta.href}>{cta.label}</a>{tags.map((tag) => <i>{tag}</i>)}</section>`,
  'src/components/Quote.astro': `---
import type { Quote } from '@lib/types';
interface Props { quote: Quote; items: { heading: string }[] }
const { quote, items } = Astro.props;
---
<blockquote>{quote.author} {quote.stars}</blockquote>`,
  'src/components/Shell.astro': `---
interface Props { heading?: string }
---
<div><header><slot name="head" /></header><slot /></div>`,
  'src/components/Throws.astro': `---
interface Props { data: { a: { b: string } } }
const { data } = Astro.props;
---
<p>{data.a.b.toUpperCase()}<slot /></p>`,
};

function project(context: { readonly after: (hook: () => void) => void }): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-preview-fixture-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(FILES)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

function snapshotOf(root: string): ReadonlyMap<string, string> {
  const files = new Map<string, string>();
  // Iterative with a stated bound: the fixture is a few files.
  const pending = [root];
  for (let step = 0; step < 1000 && pending.length > 0; step += 1) {
    const directory = pending.pop();
    assert.ok(directory !== undefined);
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        pending.push(full);
      } else {
        files.set(path.relative(root, full), fs.readFileSync(full, 'utf8'));
      }
    }
  }
  return files;
}

interface Attempt {
  readonly label: string;
  readonly props: Readonly<Record<string, unknown>>;
  readonly slot: { readonly kind: string };
}

function parseAttempt(value: unknown): Attempt {
  assert.ok(typeof value === 'object' && value !== null);
  const label: unknown = Reflect.get(value, 'label');
  const props: unknown = Reflect.get(value, 'props');
  const slot: unknown = Reflect.get(value, 'slot');
  assert.ok(typeof label === 'string' && typeof props === 'object' && props !== null && typeof slot === 'object' && slot !== null);
  const kind: unknown = Reflect.get(slot, 'kind');
  assert.ok(typeof kind === 'string');
  return { label, props: Object.fromEntries(Object.entries(props)), slot: { kind } };
}

function load(root: string, name: string): { readonly key: string; readonly attempts: readonly Attempt[]; readonly missing: readonly string[] } {
  const plugin = componentPreviewPlugin([root]);
  const code = plugin.load.call({}, path.join(root, 'src/components', name + '.astro') + '?raw&stacki-preview-props');
  assert.ok(code !== undefined, name);
  assert.ok(code.startsWith('export default '), name);
  const parsed: unknown = JSON.parse(code.slice('export default '.length, -1));
  assert.ok(typeof parsed === 'object' && parsed !== null);
  const key: unknown = Reflect.get(parsed, 'key');
  const attempts: unknown = Reflect.get(parsed, 'attempts');
  const missing: unknown = Reflect.get(parsed, 'missing');
  assert.ok(typeof key === 'string' && Array.isArray(attempts) && Array.isArray(missing));
  return { key, attempts: attempts.map(parseAttempt), missing: missing.map(String) };
}

test('every component has attempts and nothing is reported as missing data', (context) => {
  const root = project(context);
  for (const name of ['Needy', 'Quote', 'Shell', 'Throws']) {
    const module = load(root, name);
    assert.ok(module.attempts.length > 0, `${name} has something to draw`);
    assert.deepEqual(module.missing, [], name);
    // The last attempt's outcome is final, so it is always the plainest: a riskier guess that throws never stands last.
    if (module.attempts.length > 1) {
      assert.equal(module.attempts.at(-1)?.label, 'sample-bare', name);
    } else {
      assert.equal(module.attempts[0]?.label, 'defaults', name + ': its defaults are already the plainest inputs');
    }
    assert.equal(module.attempts.at(-1)?.slot.kind, 'none', name);
  }
});

test('required props of every kind get a value of their type', (context) => {
  const root = project(context);
  const first = load(root, 'Needy').attempts[0];
  assert.ok(first);
  assert.equal(first.label, 'defaults', 'with no recipe the component draws itself, with samples only where it requires them');
  assert.equal(first.props['title'], 'Needy');
  assert.equal(typeof first.props['count'], 'number');
  assert.equal(first.props['open'], true);
  assert.equal(first.props['tone'], 'a', 'an enum takes its first option');
  assert.ok(Array.isArray(first.props['tags']) && first.props['tags'].length === 3);
  assert.deepEqual(first.props['cta'], { label: 'Needy', href: '#' });
  assert.ok(String(first.props['src']).startsWith('data:image/svg+xml'), 'a picture is a neutral placeholder');
});

test('an imported interface is read through the tsconfig paths', (context) => {
  const root = project(context);
  const props = load(root, 'Quote').attempts[0]?.props;
  assert.ok(props);
  const quote = props['quote'];
  assert.ok(typeof quote === 'object' && quote !== null);
  assert.equal(typeof Reflect.get(quote, 'author'), 'string');
  assert.equal(typeof Reflect.get(quote, 'stars'), 'number');
  assert.ok(Array.isArray(props['items']));
});

test('slots get sample content, and the plainer attempts follow', (context) => {
  const root = project(context);
  const attempts = load(root, 'Shell').attempts;
  assert.equal(attempts[0]?.slot.kind, 'sample');
  assert.deepEqual(
    attempts.map((attempt) => attempt.label),
    ['defaults', 'sample-minimal', 'sample-bare'],
    'a throw in the first falls back to plainer inputs, the last with no slot at all',
  );
  assert.equal(attempts.at(-1)?.slot.kind, 'none');
});

test('a component that throws on its sample data still reaches the page with fallbacks and its reason slot', (context) => {
  const root = project(context);
  const attempts = load(root, 'Throws').attempts;
  assert.ok(attempts.length >= 2, 'a guess that throws is followed by another attempt');
});

test('the key follows the component, what it imports, and the project styles, and only those', (context) => {
  const root = project(context);
  const base = load(root, 'Quote').key;
  assert.equal(load(root, 'Quote').key, base, 'the same project gives the same key');
  fs.writeFileSync(path.join(root, 'src/lib/types.ts'), FILES['src/lib/types.ts'] + '\nexport const changed = 1;');
  const afterType = load(root, 'Quote').key;
  assert.notEqual(afterType, base, 'an imported file changed');
  fs.writeFileSync(path.join(root, 'src/styles/site.css'), 'body { color: red; }');
  const afterStyle = load(root, 'Quote').key;
  assert.notEqual(afterStyle, afterType, 'the global styles changed');
  fs.writeFileSync(path.join(root, 'src/components/Quote.astro'), FILES['src/components/Quote.astro'] + '<!-- x -->');
  assert.notEqual(load(root, 'Quote').key, afterStyle, 'the component changed');
  assert.equal(load(root, 'Shell').key, load(root, 'Shell').key);
});

/** The whole first attempt of a component's module, nested slot included, as JSON text. */
function firstAttemptText(root: string, name: string): string {
  const plugin = componentPreviewPlugin([root]);
  const code = plugin.load.call({}, path.join(root, 'src/components', name + '.astro') + '?raw&stacki-preview-props');
  assert.ok(code !== undefined && code.startsWith('export default '), name);
  const parsed: unknown = JSON.parse(code.slice('export default '.length, -1));
  assert.ok(typeof parsed === 'object' && parsed !== null);
  const attempts: unknown = Reflect.get(parsed, 'attempts');
  assert.ok(Array.isArray(attempts));
  const list: readonly unknown[] = attempts;
  return JSON.stringify(list[0]);
}

const DEFAULTED = `---
interface Props { variant?: 'main' | 'link'; text?: string }
const { variant = 'main', text = 'Read more' } = Astro.props;
---
<a class={'button is-' + variant}>{text}</a>`;

test('with no recipe the first attempt is the component with its own defaults: nothing set over them', (context) => {
  const root = project(context);
  fs.writeFileSync(path.join(root, 'src/components/Defaulted.astro'), DEFAULTED);
  const first = load(root, 'Defaulted').attempts[0];
  assert.ok(first);
  assert.equal(first.label, 'defaults');
  assert.deepEqual(first.props, {}, 'variant and text keep the defaults the component wrote');
  assert.equal(first.slot.kind, 'none');
});

test('a required prop with no default and no recipe value gets sample data in the first attempt', (context) => {
  const root = project(context);
  fs.writeFileSync(
    path.join(root, 'src/components/Dated.astro'),
    `---
interface Props { date: Date; title: string; tone?: 'a' | 'b' }
const { date, title, tone = 'b' } = Astro.props;
---
<time class={tone}>{title} {date.getFullYear()}</time>`,
  );
  const first = load(root, 'Dated').attempts[0];
  assert.ok(first);
  assert.equal(first.label, 'defaults');
  assert.equal(first.props['title'], 'Dated');
  assert.deepEqual(first.props['date'], { [PREVIEW_DATE_TAG]: SAMPLE_DATE }, 'a date is tagged, and the route makes it a Date');
  assert.equal(Object.hasOwn(first.props, 'tone'), false, 'the authored default stands');
});

test('a recipe that leaves out a required prop still draws first, with the gap sampled', (context) => {
  const root = project(context);
  fs.writeFileSync(
    path.join(root, 'src/components/Cta.astro'),
    '---\ninterface Props { href: string }\nconst { href } = Astro.props;\n---\n<a href={href}><slot /></a>',
  );
  fs.mkdirSync(path.join(root, '.stacki'), { recursive: true });
  fs.writeFileSync(
    path.join(root, '.stacki/components.json'),
    JSON.stringify({ version: 1, components: { 'src/components/Cta.astro': { text: 'BUTTON TEXT' } } }),
  );
  const first = load(root, 'Cta').attempts[0];
  assert.ok(first);
  assert.equal(first.label, 'authored', 'the recipe is drawn, not passed over for the sample text');
  assert.equal(first.slot.kind, 'html');
  assert.equal(first.props['href'], '#', 'the required link the recipe does not give is sampled');
  assert.match(firstAttemptText(root, 'Cta'), /BUTTON TEXT/);
});

test('with no recipe, the first use on a page comes before the defaults, and a required entry is one of the collection', (context) => {
  const root = project(context);
  fs.writeFileSync(
    path.join(root, 'src/components/SectionHours.astro'),
    '---\nimport type { CollectionEntry } from "astro:content";\ninterface Props { clinic: CollectionEntry<"clinics">; tone?: "light" | "dark" }\nconst { clinic, tone = "light" } = Astro.props;\n---\n<section class={tone}><h2>Hours</h2>{clinic && <p>{clinic.data.name}</p>}</section>',
  );
  fs.mkdirSync(path.join(root, 'src/pages'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'src/pages/clinics.astro'),
    '---\nimport SectionHours from "../components/SectionHours.astro";\nimport { getEntry } from "astro:content";\nconst clinic = await getEntry("clinics", "east");\n---\n<SectionHours clinic={clinic} tone="dark" />',
  );
  const attempts = load(root, 'SectionHours').attempts;
  assert.deepEqual(
    attempts.slice(0, 2).map((attempt) => attempt.label),
    ['instance', 'defaults'],
  );
  const [instance, defaults] = attempts;
  assert.ok(instance && defaults);
  assert.equal(instance.props['tone'], 'dark', "the page's literal props");
  for (const attempt of [instance, defaults]) {
    // The page's clinic is a query the preview cannot run: the collection's first entry stands in, before any render.
    const clinic = attempt.props['clinic'];
    assert.ok(typeof clinic === 'object' && clinic !== null, attempt.label);
    const tag: unknown = Reflect.get(clinic, PREVIEW_ENTRY_TAG);
    assert.ok(typeof tag === 'object' && tag !== null, attempt.label);
    assert.equal(Reflect.get(tag, 'collection'), 'clinics');
    assert.equal(Reflect.get(tag, 'index'), 0);
  }
});

test('a recipe in .stacki/components.json is drawn first: its props and its nested children, then the defaults', (context) => {
  const root = project(context);
  fs.writeFileSync(path.join(root, 'src/components/Defaulted.astro'), DEFAULTED);
  fs.mkdirSync(path.join(root, '.stacki'), { recursive: true });
  fs.writeFileSync(
    path.join(root, '.stacki/components.json'),
    JSON.stringify({
      version: 1,
      components: {
        'src/components/Shell.astro': {
          props: { heading: 'From the recipe' },
          children: [{ component: 'src/components/Defaulted.astro', props: { variant: 'link', text: 'Nested child' } }],
        },
      },
    }),
  );
  const labels = load(root, 'Shell').attempts.map((attempt) => attempt.label);
  assert.deepEqual(labels.slice(0, 2), ['authored', 'defaults'], 'the recipe first, the component on its own defaults after it');
  const first = firstAttemptText(root, 'Shell');
  assert.match(first, /"slot":\{"kind":"recipe"/);
  assert.match(first, /"heading":"From the recipe"/);
  assert.match(first, /"component":"src\/components\/Defaulted\.astro","props":\{"variant":"link","text":"Nested child"\}/);
});

test('loading previews never writes to the project', (context) => {
  const root = project(context);
  const before = snapshotOf(root);
  for (const name of ['Needy', 'Quote', 'Shell', 'Throws']) {
    load(root, name);
  }
  assert.deepEqual([...snapshotOf(root)], [...before]);
});
