// Palette hover previews must provide visible text without replacing authored defaults.
// Exercise real schema parsing, exact glob selection, and the generated Astro route.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const compiler = require('@astrojs/compiler');
const { waitFor, waitForSteady } = require('../../helpers/waitFor.js');
const {
  componentPreviewInputs,
  componentPreviewPath,
  componentPreviewPlugin,
  renderComponentPreviewAttempt,
  renderComponentPreviewGuard,
  renderComponentPreviewPage,
  previewContextRoute,
  previewSupportFiles,
} = require('#dist/electron/previewServer/componentPreview.js');

// Null as a boundary receives it, parsed from JSON: inputs may hold it; our values never do.
const jsonNull = JSON.parse('null');

const accordion = `---
type Props = {
  render?: boolean;
  heading?: string;
  headingTag?: 'h2' | 'h3';
  open?: boolean;
};
const { render = true, heading, headingTag = 'h3', open = false } = Astro.props;
const content = await slotContent(Astro.slots);
---
{render && heading && content && (
  <details open={open}><summary>{heading}</summary>{content}</details>
)}
`;

test('a conditional accordion receives its missing heading and keeps its authored behavior', () => {
  const inputs = componentPreviewInputs(accordion, 'AccordionItem');
  assert.deepEqual(inputs.props, { heading: 'AccordionItem' });
  assert.equal('open' in inputs.props, false, 'the component retains its authored closed state');
});

test('false, empty, numeric and expression defaults are not replaced or evaluated', () => {
  const source = `---
type Props = {
  title?: string; heading?: string; label?: string; render?: boolean; count?: number;
};
const {
  title = '', heading = authoredTitle(), label = 'Saved', render = false, count = 0,
} = Astro.props;
---
<h2>{title}{heading}{label}</h2>`;
  assert.deepEqual(componentPreviewInputs(source, 'Card').props, {});
  const fields = `---
type Props = {
  title?: string;
  src: string;
  href: string;
  class?: string;
  render?: boolean;
  tag: 'h2' | 'h3';
  variant?: 'small' | 'large';
  count?: number;
};
---
<slot />`;
  assert.deepEqual(componentPreviewInputs(fields, 'Card').props, {
    title: 'Card',
    render: true,
    tag: 'h2',
  });
});

test('preview metadata rejects malformed inputs, never a long name or a large source', () => {
  assert.throws(() => componentPreviewInputs({}, 'Card'), /expected string/);
  assert.doesNotThrow(() => componentPreviewInputs('', 'x'.repeat(2_000)));
  assert.doesNotThrow(
    () => componentPreviewInputs(`---\n---\n<p>${'x'.repeat(10 * 1024 * 1024 + 1)}</p>`, 'Card'),
    'a source past the old 10 MB bound previews',
  );
});

test('required page data blocks standalone rendering without inventing object values', () => {
  const source = `---
import type { PageData } from './queries';
interface Props { data: PageData; heading: string; }
const { data, heading } = Astro.props;
const labels = data.entries.map((entry) => entry.label);
---
<h2>{heading}</h2>`;
  assert.deepEqual(componentPreviewInputs(source, 'Overview'), {
    props: { heading: 'Overview' },
    missing: ['data'],
    slot: { kind: 'name' },
  });
});

test('optional props and authored defaults do not block previews', () => {
  const source = `---
interface Props {
  data?: PageData;
  items: Item[];
  count: number;
  title: string;
  visible: boolean;
  tag: 'h2' | 'h3';
}
const { data, items = [], count = 0, title = '', visible = false, tag } = Astro.props;
---
<h2>{title}</h2>`;
  assert.deepEqual(componentPreviewInputs(source, 'Card'), {
    props: { tag: 'h2' },
    missing: [],
    slot: { kind: 'name' },
  });
});

test('required unsampled primitive, array, and object props remain unavailable', () => {
  const source = `---
interface Props { src: string; count: number; active: boolean; items: Item[]; data: object; }
---
<div />`;
  assert.deepEqual(componentPreviewInputs(source, 'Card'), {
    props: {},
    missing: ['src', 'count', 'active', 'items', 'data'],
    slot: { kind: 'name' },
  });
});

test('a sampled instance supplies props, fills required inputs and replaces the name slot', () => {
  const source = `---
interface Props { variant?: 'primary' | 'secondary'; text?: string; src: string; data: PageData; }
const { variant = 'primary', text = 'Button Text' } = Astro.props;
---
<div class={variant}>{text}<slot /></div>`;
  const sample = { props: { text: 'Choose a campus', variant: 'secondary', src: '/a.png' }, slot: { kind: 'none' } };
  assert.deepEqual(componentPreviewInputs(source, 'ButtonMain', sample), {
    props: { text: 'Choose a campus', variant: 'secondary', src: '/a.png' },
    missing: ['data'],
    slot: { kind: 'none' },
  });
  assert.deepEqual(componentPreviewInputs(source, 'ButtonMain').slot, { kind: 'name' }, 'without an instance the name stays the slot placeholder');
});

test('exact project paths distinguish duplicate component names and support layouts', () => {
  const paths = ['/src/components/One/Card.astro', '/src/components/Two/Card.astro', '/src/layouts/BaseLayout.astro'];
  assert.equal(componentPreviewPath(paths, 'src/components/Two/Card.astro', 'Card'), paths[1]);
  assert.equal(componentPreviewPath(paths, 'src/layouts/BaseLayout.astro', 'BaseLayout'), paths[2]);
  assert.equal(componentPreviewPath(paths, '', 'Card'), paths[0], 'legacy name URLs still work');
  for (const selected of ['../../Card.astro', '/etc/Card.astro', 'src/pages/Card.astro', 'src/components/Missing/Card.astro']) {
    assert.equal(componentPreviewPath(paths, selected, 'Card'), undefined, 'invalid explicit paths cannot fall back to another component with the same name');
  }
  assert.equal(componentPreviewPath(paths, '', '<script>'), undefined);
  assert.throws(() => componentPreviewPath(paths, jsonNull, 'Card'), /expected string/);
  const many = Array.from({ length: 60_000 }, (_, at) => `/src/components/C${at}.astro`);
  const long = `src/components/${'deep/'.repeat(1_000)}Card.astro`;
  assert.equal(componentPreviewPath(many, 'src/components/C59999.astro', 'C59999'), many[59_999]);
  assert.equal(componentPreviewPath([`/${long}`], long, 'Card'), `/${long}`);
});

test('preview canvas keeps authored html and body backgrounds with their text colors', () => {
  const { JSDOM } = require('jsdom');
  const styles = renderComponentPreviewPage().match(/<style>([\s\S]*?)<\/style>/)?.[1];
  assert.ok(styles, 'the test exercises the actual generated preview canvas styles');
  const dom = new JSDOM(`<html><head><style>
    html { background: #111111; }
    body { background: #222222; color: #eeeeee; }
    </style><style>${styles}</style></head><body><div id="avb-stage">Card</div></body></html>`);
  try {
    const { document, getComputedStyle } = dom.window;
    assert.equal(getComputedStyle(document.documentElement).backgroundColor, 'rgb(17, 17, 17)');
    assert.equal(getComputedStyle(document.body).backgroundColor, 'rgb(34, 34, 34)');
    assert.equal(getComputedStyle(document.body).color, 'rgb(238, 238, 238)');
  } finally {
    dom.window.close();
  }
});

test('generated Astro route keeps its default slot and loads the selected source', async () => {
  const template = renderComponentPreviewPage();
  assert.match(template, /src\/layouts\/\*\*\/\*\.astro/);
  // The component itself is drawn by the attempt component, inside a guard that catches a throw.
  const attempt = renderComponentPreviewAttempt();
  assert.match(attempt, /<C \{\.\.\.props\}>\{name\}<\/C>/);
  assert.match(attempt, /<C \{\.\.\.props\}><Fragment set:html=\{slot\.html\} \/>/, 'sampled plain children fill the slot');
  assert.match(attempt, /<C \{\.\.\.props\} \/>/, 'a self-closing instance renders without slot content');
  assert.match(attempt, /const props = await revive\(attempt\.props, 0\);/, 'sample dates and entries become real values before the component reads them');
  assert.match(attempt, /await import\('astro:content'\)/, "an entry is the project's own, read from its collection");
  assert.match(attempt, /<Fragment slot="fallback">/, "the next attempt is the guard's fallback");
  assert.doesNotMatch(attempt, /__STACKI_/);
  const guard = renderComponentPreviewGuard();
  assert.match(guard, /await Astro\.slots\.render\('default'\)/);
  assert.match(guard, /catch \(error\)/, 'a throw is caught and becomes a reason');
  assert.match(guard, /function previewRendersOnlyName/);
  assert.doesNotMatch(guard, /__STACKI_/);
  for (const [name, text] of Object.entries(previewSupportFiles())) {
    const compiledSupport = await compiler.transform(text, { filename: name });
    assert.equal(compiledSupport.diagnostics.filter((item) => item.severity === 1).length, 0, name);
  }
  assert.match(template, /<html \{\.\.\.htmlAttributes\} class=\{\[htmlAttributes\.class, 'stacki-designer'\]/, "the page is in the project's design mode");
  assert.match(template, /<body \{\.\.\.bodyAttributes\}>\s*\{contextStyles\.map/, 'site-wide styles follow the project stylesheets');
  assert.match(template, /avb:component-preview/);
  assert.match(template, /reportStatus\('empty', /, 'an empty preview says why');
  assert.match(template, /reportStatus\('ready'\)/);
  assert.doesNotMatch(template, /__STACKI_PREVIEW_/);
  assert.doesNotMatch(template, /require\(|componentPreview\.js|node:/, 'edge-rendered pages cannot import the app CommonJS or Node helpers');
  const compiled = await compiler.transform(template, { filename: 'preview.astro' });
  assert.equal(compiled.diagnostics.filter((item) => item.severity === 1).length, 0);
  assert.doesNotMatch(compiled.code, /__stacki_unused_|\[undefined\]/, 'the preview must not create artificial named slots');

  const loaded = [];
  const selected = '/src/components/Two/Card.astro';
  const paths = ['/src/components/One/Card.astro', selected];
  const modules = Object.fromEntries(
    paths.map((file) => [
      file,
      async () => {
        loaded.push(file);
        return { default: 'Component' };
      },
    ]),
  );
  const sources = Object.fromEntries(
    paths.map((file) => [
      file,
      async () => {
        loaded.push(file + '?raw&stacki-preview-props');
        const inputs = componentPreviewInputs(accordion, path.basename(file, '.astro'));
        return { key: 'k', missing: [], attempts: [{ label: 'authored', props: inputs.props, slot: inputs.slot }] };
      },
    ]),
  );
  const frontmatter = template
    .split('---')[1]
    .replace(/export const prerender = false;/, '')
    .replace("import 'virtual:stacki-component-preview-styles';", '')
    .replace("import { contextStyles, htmlAttributes, bodyAttributes } from 'virtual:stacki-component-preview-context';", '')
    .replace("import { packageModules, packageInputs } from 'virtual:stacki-package-components';", '')
    .replace("import Attempt from './stacki-preview-attempt.astro';", '')
    .replaceAll('import.meta.glob', 'glob');
  assert.doesNotMatch(frontmatter, /import /, 'every virtual import is removed before the frontmatter runs');
  const run = vm.runInNewContext(`(async () => { ${frontmatter}; return { name, C, attempts, missing, recipeModules }; })`, {
    Astro: { url: new URL('http://localhost/__avb/preview?p=' + selected) },
    packageModules: {},
    packageInputs: {},
    glob: (_pattern, options) => (options?.eager ? {} : options?.query ? sources : modules),
  });
  const result = await run();
  assert.equal(result.name, 'Card');
  assert.deepEqual({ ...result.attempts[0].props }, { heading: 'Card' });
  assert.equal(result.attempts[0].slot.kind, 'name');
  assert.deepEqual(loaded, [selected + '?raw&stacki-preview-props', selected]);

  // A recipe's nested components load before rendering, keyed as the recipe names them.
  loaded.length = 0;
  const nested = 'src/components/One/Card.astro';
  sources[selected] = async () => ({
    key: 'k',
    missing: [],
    attempts: [{ label: 'authored', props: {}, slot: { kind: 'recipe', node: {}, files: ['src/components/Two/Card.astro', nested] } }],
  });
  const recipe = await run();
  assert.equal(recipe.attempts[0].slot.kind, 'recipe');
  assert.deepEqual(Object.keys(recipe.recipeModules), ['src/components/Two/Card.astro', nested]);
  assert.deepEqual(loaded, [selected, '/' + nested], 'the owner loads once as the component, then the nested one');

  loaded.length = 0;
  sources[selected] = async () => ({ key: 'k', attempts: [], missing: ['data'] });
  const unavailable = await run();
  assert.equal(unavailable.C, jsonNull, 'missing required data must prevent component execution');
  assert.deepEqual(loaded, [], 'the component module is not even imported without its data');
});

test('Vite metadata exports plain ESM data and reflects source edits', async (context) => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-hover-metadata-'));
  context.after(() => fs.rmSync(project, { recursive: true, force: true }));
  const file = path.join(project, 'src', 'components', 'AccordionItem.astro');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, accordion);
  const plugin = componentPreviewPlugin([project]);
  const id = file + '?raw&stacki-preview-props';
  const first = plugin.load(id);
  assert.match(first, /^export default /);
  assert.doesNotMatch(first, /require|exports|node:|Astro\.props/);
  const imported = await import('data:text/javascript,' + encodeURIComponent(first));
  assert.deepEqual(imported.default.missing, []);
  assert.match(imported.default.key, /^[0-9a-f]{28}$/, 'every module names the key of its snapshot');
  const labels = imported.default.attempts.map((item) => item.label);
  assert.deepEqual(
    labels,
    ['defaults', 'sample-minimal', 'sample-bare'],
    'with no recipe or instance the route draws its own defaults first, then plainer ones',
  );
  assert.deepEqual(imported.default.attempts[0].props, { heading: 'AccordionItem' });
  assert.equal(imported.default.attempts[0].slot.kind, 'sample');
  fs.writeFileSync(file, accordion.replace('heading, headingTag', "heading = 'Saved', headingTag"));
  const edited = await import('data:text/javascript,' + encodeURIComponent(plugin.load(id)));
  assert.deepEqual(edited.default.attempts[0].props, {}, 'a later load sees authored defaults after a source edit');
  assert.notEqual(edited.default.key, imported.default.key, 'an edit changes the key, so its snapshot is made again');
  for (const query of ['', '?raw', '?stacki-preview-props', '?raw&not-stacki-preview-props']) {
    assert.equal(plugin.load(file + query), undefined);
  }
  for (const relative of ['src/pages/index.astro', 'src/components/../../private.astro', '../outside.astro', 'src/components/private.json']) {
    assert.throws(() => plugin.load(path.join(project, relative) + '?raw&stacki-preview-props'), /must belong to a project component or layout/);
  }
});

test('the preview page answers the pointer but never acts: clicks, presses and submits stop, and are reported', async () => {
  const { JSDOM } = require('jsdom');
  const script = renderComponentPreviewPage().match(/<script is:inline>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, 'the test runs the generated page script itself');
  const dom = new JSDOM(
    `<body><div id="avb-stage"><a href="https://example.com/away">Link</a><form><button>Send</button></form></div><div id="avb-empty"></div></body>`,
    { url: 'http://localhost/__avb/preview', runScripts: 'outside-only', pretendToBeVisual: true },
  );
  try {
    const { window } = dom;
    const posted = [];
    window.addEventListener('message', (event) => posted.push(event.data));
    const reached = [];
    window.document.querySelector('a').addEventListener('click', () => reached.push('component click'));
    window.eval(script);
    const link = window.document.querySelector('a');
    link.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }));
    link.dispatchEvent(new window.MouseEvent('mousemove', { bubbles: true }));
    const press = new window.MouseEvent('mousedown', { bubbles: true, cancelable: true });
    link.dispatchEvent(press);
    assert.equal(press.defaultPrevented, true, 'a press takes no focus and starts no selection');
    const click = new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    link.dispatchEvent(click);
    assert.equal(click.defaultPrevented, true, 'a link does not navigate');
    assert.deepEqual(reached, [], "the component's own click handler never runs");
    const submit = new window.Event('submit', { bubbles: true, cancelable: true });
    window.document.querySelector('form').dispatchEvent(submit);
    assert.equal(submit.defaultPrevented, true, 'a form does not submit');
    // Messages arrive a task later; the list must reach both gestures and then stay put (a move adds nothing).
    const gestures = await waitForSteady({
      what: 'the gestures the page posts',
      read: () => posted.filter((data) => data.type === 'avb:component-preview-gesture').map((data) => data.gesture),
      until: (list) => list.length >= 2,
    });
    assert.deepEqual(gestures, ['pointer', 'click'], 'the pointer coming in once, then the click; a move inside says nothing new');
  } finally {
    dom.window.close();
  }
});

test('a card takes its context from the page that uses the component, else the home page', () => {
  assert.equal(previewContextRoute(undefined), '/');
  assert.equal(previewContextRoute('src/pages/index.astro'), '/');
  assert.equal(previewContextRoute('src/pages/clinics.astro'), '/clinics');
  assert.equal(previewContextRoute('src/pages/clinics/index.astro'), '/clinics');
  assert.equal(previewContextRoute('src/pages/blog/post.md'), '/blog/post');
  assert.equal(previewContextRoute('src/pages/blog/[slug].astro'), '/', 'a page with a parameter has no one address');
  assert.equal(previewContextRoute('src/components/Nav.astro'), '/', 'a use inside another component');
  assert.equal(previewContextRoute('src/pages/a b.astro'), '/', 'an address that would need escaping');
});

test("a snapshot carries its page's context: styles, SVG definitions and scripts, then pictures as data, before it captures", async () => {
  // The page a component lives on shapes it (a layout's clipPath that a layout script puts on every button), and the
  // editor that shows a picture is another origin than the dev server, which refuses it the files. Here the context page
  // is answered by a stub of fetch, the layout script is a module the stub page names, and the capture is read back.
  const { JSDOM } = require('jsdom');
  const script = renderComponentPreviewPage().match(/<script is:inline>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, 'the test runs the generated page script itself');
  const dom = new JSDOM(
    `<head><meta name="avb-layout" content="snapshot"><meta name="avb-key" content="k"><meta name="avb-context" content="/clinics"><style>#avb-stage{}</style></head><body><div id="avb-stage"><button class="button_wrap" style="background: url(/bg.png)">Go</button></div><div id="avb-empty"></div></body>`,
    { url: 'http://localhost:4321/__avb/preview?p=x', runScripts: 'outside-only' },
  );
  try {
    const { window } = dom;
    const asked = [];
    const contextPage =
      '<html class="theme-dark"><head><style data-vite-dev-id="/site/src/styles/shapes.css">.button_wrap{clip-path:url(#wave)}</style>' +
      '<script type="module" src="/src/layouts/Layout.astro?astro&type=script&index=0&lang.ts"></script>' +
      '<script type="module" src="https://tags.example.com/analytics.js"></script></head>' +
      '<body><svg width="0" height="0"><defs><clipPath id="wave" onclick="x()"><path d="M0 0h1v1z"/><script>alert(1)</script></clipPath></defs></svg></body></html>';
    window.fetch = (address) => {
      asked.push(String(address));
      if (String(address) === '/clinics') {
        return Promise.resolve({ ok: true, text: () => Promise.resolve(contextPage) });
      }
      return Promise.resolve({ ok: false, blob: () => Promise.resolve(undefined) });
    };
    window.requestAnimationFrame = (callback) => setTimeout(callback, 0);
    window.HTMLElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, right: 120, bottom: 40, width: 120, height: 40 });
    const posted = [];
    window.addEventListener('message', (event) => posted.push(event.data));
    window.eval(script);
    await waitFor({
      what: "the context page's script to be added",
      read: () => window.document.querySelector('script[data-avb-context]') !== null,
      until: (present) => present,
    });
    const added = [...window.document.querySelectorAll('script[data-avb-context]')].map((element) => element.getAttribute('src'));
    assert.deepEqual(added, ['/src/layouts/Layout.astro?astro&type=script&index=0&lang.ts'], "the project's own script runs; a third-party one does not");
    assert.equal(posted.filter((data) => data.type === 'avb:component-preview-snapshot').length, 0, 'no capture while the script loads');
    // The layout script runs: here, by hand, what it would do.
    window.document.querySelector('.button_wrap').setAttribute('data-wave', 'on');
    window.document.querySelector('script[data-avb-context]').dispatchEvent(new window.Event('load'));
    const snapshot = await waitFor({
      what: 'the snapshot once the script has run',
      read: () => posted.find((data) => data.type === 'avb:component-preview-snapshot'),
      until: (found) => found !== undefined,
    });
    assert.ok(snapshot, 'captured once the script has run');
    assert.deepEqual(asked.slice(0, 1), ['/clinics'], 'the context is read from the page that uses the component');
    assert.match(snapshot.html, /data-wave="on"/, "the script's work is in the picture");
    assert.match(
      snapshot.html,
      /<clipPath id="wave"><path d="M0 0h1v1z"><\/path><\/clipPath>/,
      'the definition travels with the picture, without script or handler',
    );
    assert.match(snapshot.html, /class="theme-dark/, "the page's theme class");
    assert.match(snapshot.html, /url\(&quot;__AVB_ORIGIN__\/bg\.png&quot;\)/, 'an address the dev server could not give is made absolute');
  } finally {
    dom.window.close();
  }
});

test('a snapshot page that gets no animation frames still settles, and says nothing is there only once it has loaded', async () => {
  // Chromium gives a cross-origin frame it does not paint no animation frames: every palette tile once waited on one
  // and timed out. Here requestAnimationFrame never calls back, the document is still loading at first (an empty
  // stage then is not an answer), and the component's box appears when the page loads.
  const { JSDOM } = require('jsdom');
  const script = renderComponentPreviewPage().match(/<script is:inline>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, 'the test runs the generated page script itself');
  const dom = new JSDOM(
    `<head><meta name="avb-layout" content="snapshot"><meta name="avb-key" content="k"></head><body><div id="avb-stage"><p>Card</p></div><div id="avb-empty"></div></body>`,
    { url: 'http://localhost/__avb/preview', runScripts: 'outside-only' },
  );
  try {
    const { window } = dom;
    let state = 'loading';
    Object.defineProperty(window.document, 'readyState', { get: () => state });
    window.requestAnimationFrame = () => 0;
    let box = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    window.HTMLElement.prototype.getBoundingClientRect = () => box;
    const posted = [];
    window.addEventListener('message', (event) => posted.push(event.data));
    window.eval(script);
    // Nothing is meant to be posted while the page loads: the list must stay empty through a quiet span.
    const early = await waitForSteady({
      what: 'what the page posts while it loads',
      read: () => posted.filter((data) => data.type === 'avb:component-preview'),
      until: () => true,
    });
    assert.deepEqual(early, [], 'an empty stage before the page loads is not reported as empty');
    state = 'complete';
    box = { left: 0, top: 0, right: 320, bottom: 80, width: 320, height: 80 };
    window.dispatchEvent(new window.Event('load'));
    const snapshot = await waitFor({
      what: 'the snapshot without an animation frame',
      read: () => posted.find((data) => data.type === 'avb:component-preview-snapshot'),
      until: (found) => found !== undefined,
    });
    const statuses = posted.filter((data) => data.type === 'avb:component-preview').map((data) => data.status);
    assert.deepEqual(statuses, ['ready'], 'it fits without an animation frame, and never says empty');
    assert.ok(snapshot, 'the snapshot is captured without an animation frame');
    assert.match(snapshot.html, /<p>Card<\/p>/);
    assert.equal(JSON.stringify(snapshot.box), JSON.stringify({ left: 0, top: 0, width: 320, height: 80 }));
  } finally {
    dom.window.close();
  }
});
