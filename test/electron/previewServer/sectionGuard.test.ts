// Goal: one component that throws while it renders becomes a placeholder, and nothing else on the page changes
// (electron/previewServer/sectionGuard.ts). The transform guards a project component's compiled module and leaves
// every other module alone, moving no column; the guard passes a healthy section's output through unchanged and in
// order, and turns a throw at each moment Astro can raise one (as the instance is made, as it first runs, through
// `init` before the render, as it renders, sync or async) into the placeholder for that section only.
// Method: the transform runs on the module Astro's compiler writes (copied from @astrojs/compiler-rs output) and on
// modules it must skip. The guard wraps a stand-in for Astro's renderComponent that hands back render instances of the
// shape Astro's runtime does (`render(destination)`, an optional `init`), and each case renders three sections in a row
// into one destination, as a page does. The real dev server is exercised by test/electron/app/canvasSectionFailure.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SECTION_GUARD_GLOBAL, guardCompiledComponent, guardRenderComponent, sectionGuardPlugin } from '#dist/electron/previewServer/sectionGuard.js';
import { SECTION_FAILURE_TAG } from '#dist/shared/page/sectionFailure.js';
import '#dist/electron/previewServer/previewMarkers.js';

const ROOT = '/site';
const COMPILED = [
  'import { render as $$render, createComponent as $$createComponent, renderComponent as $$renderComponent } from "astro/runtime/server/index.js";',
  'import Hero from "../components/Hero.astro";',
  'const $$Index = $$createComponent(($$result, $$props, $$slots) => {',
  '\treturn $$render`<main>${$$renderComponent($$result, "Hero", Hero, {})}</main>`;',
  '}, "/site/src/pages/index.astro", undefined);',
  'export default $$Index;',
  '',
].join('\n');

test('a project component module is guarded, and no column of it moves', () => {
  const guarded = guardCompiledComponent(COMPILED, '/site/src/pages/index.astro', ROOT);
  assert.ok(guarded !== undefined);
  const before = COMPILED.split('\n').slice(0, -1); // The module's lines, without the empty one after its last newline.
  const after = guarded.split('\n');
  assert.deepEqual(
    after.slice(0, before.length).map((line) => line.length),
    before.map((line) => line.length),
  );
  assert.match(after[0] ?? '', /renderComponent as \$\$avbRenderRawCmp/);
  assert.match(guarded, /const \$\$renderComponent = typeof globalThis\["__stackiSectionGuard"\] === 'function'/);
  assert.match(guarded, /"src\/pages\/index\.astro"\) : \$\$avbRenderRawCmp;\n$/);
});

test('modules that are not a project component are left alone', () => {
  assert.equal(guardCompiledComponent(COMPILED, '/site/src/pages/index.astro?astro&type=style&index=0&lang.css', ROOT), undefined);
  assert.equal(guardCompiledComponent(COMPILED, '/site/src/lib/data.ts', ROOT), undefined);
  assert.equal(guardCompiledComponent(COMPILED, '/elsewhere/src/pages/index.astro', ROOT), undefined);
  assert.equal(guardCompiledComponent(COMPILED, '/site/node_modules/kit/Card.astro', ROOT), undefined);
  assert.equal(guardCompiledComponent('export default 1;\n', '/site/src/components/Plain.astro', ROOT), undefined);
});

test('the plugin guards only once the dev server has said where the project is', () => {
  const plugin = sectionGuardPlugin();
  assert.equal(plugin.transform(COMPILED, '/site/src/pages/index.astro'), undefined);
  plugin.configResolved({ root: ROOT });
  assert.ok(plugin.transform(COMPILED, '/site/src/pages/index.astro')?.includes('$$avbRenderRawCmp'));
});

test('loading the marker module installs the guard where compiled modules find it', () => {
  assert.equal(Reflect.get(globalThis, SECTION_GUARD_GLOBAL), guardRenderComponent);
});

// --- the guard at render time -----------------------------------------------------------------------------------

interface Destination {
  readonly write: (chunk: unknown) => void;
}
type Section = (destination: Destination) => unknown;
type Make = () => unknown;

// A stand-in for Astro's renderComponent: the component is a function that makes its instance.
const render = (...args: unknown[]): unknown => {
  const make = args[2];
  assert.ok(typeof make === 'function');
  return Reflect.apply(make, undefined, []);
};
const instance = (draw: Section): unknown => ({ render: draw });
const moduleOf = (file: string): { readonly moduleId: string } => ({ moduleId: `${ROOT}/${file}` });

// Renders the sections in a row into one destination, as a page does, and returns what it wrote.
async function page(sections: readonly { readonly name: string; readonly make: Make; readonly file?: string }[]): Promise<string> {
  const guarded = guardRenderComponent(render, ROOT, 'src/pages/index.astro');
  const chunks: string[] = [];
  const destination: Destination = { write: (chunk) => void chunks.push(String(chunk)) };
  for (const section of sections) {
    const component = Object.assign(section.make, section.file === undefined ? {} : moduleOf(section.file));
    const made = guarded(undefined, section.name, component, {}, {});
    assert.ok(typeof made === 'object' && made !== null);
    const draw: unknown = Reflect.get(made, 'render');
    assert.ok(typeof draw === 'function');
    await Reflect.apply(draw, made, [destination]);
  }
  return chunks.join('');
}

const good =
  (text: string): Make =>
  () =>
    instance((destination) => destination.write(`<p>${text}</p>`));
const placeholder = (html: string): RegExpMatchArray | undefined =>
  html.match(new RegExp(`<${SECTION_FAILURE_TAG} [^>]*data-avb-failed-file="([^"]*)"[^>]*data-avb-failed-name="([^"]*)"`)) ?? undefined;

const quiet = async <T>(run: () => Promise<T>): Promise<T> => {
  const original = console.error;
  console.error = () => undefined; // The guard logs each failure; the test reads what it wrote instead.
  try {
    return await run();
  } finally {
    console.error = original;
  }
};

const throwingAt: readonly { readonly when: string; readonly make: Make }[] = [
  {
    when: 'as the instance is made',
    make: () => {
      throw new TypeError('made');
    },
  },
  { when: 'as an async instance is made', make: () => Promise.reject(new Error('later')) },
  {
    when: 'as it renders',
    make: () =>
      instance((destination) => {
        destination.write('<section><h2>half');
        throw new Error('rendering');
      }),
  },
  {
    when: 'as it renders, asynchronously',
    make: () =>
      instance(async (destination) => {
        destination.write('<section><h2>half');
        await Promise.resolve();
        throw new Error('async rendering');
      }),
  },
  {
    when: 'through init, before the render',
    make: () => ({
      init: () => {
        throw new Error('frontmatter');
      },
      render(this: { readonly init: () => unknown }, destination: Destination) {
        destination.write(String(this.init()));
      },
    }),
  },
];

for (const { when, make } of throwingAt) {
  test(`a section that throws ${when} is a placeholder, and the sections around it render`, async () => {
    const html = await quiet(() =>
      page([
        { name: 'First', make: good('first') },
        { name: 'Broken', make, file: 'src/components/Broken.astro' },
        { name: 'Last', make: good('last') },
      ]),
    );
    assert.ok(html.startsWith('<p>first</p>'), html);
    assert.ok(html.endsWith('<p>last</p>'), html);
    const found = placeholder(html);
    assert.equal(found?.[1], 'src/components/Broken.astro');
    assert.equal(found?.[2], 'Broken');
    assert.doesNotMatch(html, /half/, 'a section that broke halfway leaves none of its markup');
  });
}

test('healthy sections pass through unchanged and in order, sync and async alike', async () => {
  const late: Make = () =>
    instance(async (destination) => {
      await Promise.resolve();
      destination.write('<p>late</p>');
    });
  const html = await page([
    { name: 'First', make: good('first') },
    { name: 'Late', make: late },
    { name: 'Last', make: good('last') },
  ]);
  assert.equal(html, '<p>first</p><p>late</p><p>last</p>');
});

test('a component without a file of its own is named by the file that calls it', async () => {
  const html = await quiet(() =>
    page([
      {
        name: 'Widget',
        make: () => {
          throw new Error('framework');
        },
      },
    ]),
  );
  assert.equal(placeholder(html)?.[1], 'src/pages/index.astro');
});

test('a Fragment is not a section: it renders, and throws, as its caller', () => {
  const guarded = guardRenderComponent(render, ROOT, 'src/pages/index.astro');
  const made = guarded(undefined, 'Fragment', good('inside'), {}, {});
  assert.ok(typeof made === 'object' && made !== null);
  assert.equal(typeof Reflect.get(made, 'render'), 'function');
  assert.throws(
    () =>
      guarded(undefined, 'Fragment', () => {
        throw new Error('fragment');
      }),
    /fragment/,
  );
});

test('the guard’s own preconditions are assertions', () => {
  assert.throws(() => guardRenderComponent(render, ROOT, ''), /guardRenderComponent: the calling file is named/);
});
