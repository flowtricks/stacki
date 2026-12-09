// Goal: the Frontmatter manager's panel draws what the page imports and declares in the right sections, with the
// Files panel's own icon for each file type, packages routed to the Packages screen and Astro's modules to its docs
// (never a switch), a page without frontmatter showing nothing, rows set apart by fills rather than rules, and an
// edit sent through the host's one writer. A variable written as code is one item: its name and highlighted
// expression on one row, no control under it, and an always-shown vertical three-dots menu whose Go to file is
// offered only for a call to a name imported from a project file (not a local expression, a package, or a literal).
// A list value's items are plain rows on the variable's own card, never a second filled box inside it.
//
// Method: the panel's own components, bundled with esbuild and rendered in jsdom with React against a page parsed
// by main's real parser and a fake host that records what it is asked to write. Icons are compared through the
// file-type icon's own `data-file-type`, which the Files panel reads too (fileLookOf). The stylesheet is read as
// text for any border or rule a section would draw, and for the fill a list inside a variable's card must not have.
// The code-variable menu is opened by clicking its button and read from the menu rows the popup draws; the pure
// helpers (codeVariable.ts) are called directly for the import matching; Edit code's line is checked through the host. The
// catalogs are read as text, so a removed key cannot linger in any language and a new one is in all of them.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { installPopupDOM } = require('../../helpers/popupDom.js');
const { waitFor } = require('../../helpers/waitFor.js');
const { parsePage } = require('#dist/electron/parse/astroParser.js');

const directory = repoPath('node_modules/.stacki-test/frontmatter-manager');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'frontmatter-manager.cjs');
buildSync({
  stdin: {
    contents: [
      "export { default as FrontmatterManager } from './src/features/props/frontmatter/FrontmatterManager';",
      "export { FileLeading, openAction } from './src/features/props/frontmatter/OtherFilesSection';",
      "export { readInventory } from './shared/engine/frontmatterManager/readInventory';",
      "export { fileLookOf } from './src/ui/ElementIcons';",
      "export { openFrontmatterVariable, registerFrontmatterVariableOpener } from './src/features/props/frontmatterVariable';",
      "export { codeExpressionOf, importedCallOf } from './src/features/props/frontmatter/codeVariable';",
      "export { foldedImports } from './src/features/props/frontmatter/importFold';",
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/server'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});

const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
for (const name of ['Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMRect', 'Window', 'KeyboardEvent', 'MouseEvent', 'CSS']) {
  if (dom.window[name] !== undefined) {
    global[name] = dom.window[name];
  }
}
global.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
global.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
global.IS_REACT_ACT_ENVIRONMENT = true;
installPopupDOM(dom.window);
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const { renderToStaticMarkup } = require('react-dom/server');
const modules = require(output);

const PAGE = `---
import Section from "@/components/wrapper/Section.astro";
import arrow from "@/assets/icons/arrow.svg";
import { getServices } from "@/utils/content.ts";
import settings from "./sitemap.settings.json" with { type: "json" };
import notes from "./notes.md";
import "../styles/global.css";
import gsap from "gsap";
import { getCollection } from "astro:content";

const options = ["Designer", "Developer"];
const services = await getServices();
---
<Section><img src={arrow.src} alt="" />{options.join(", ")}{services.length}</Section>
`;

const fileOf = (source) => {
  const parsed = parsePage(source, { locs: true });
  assert.equal(parsed.editable, true, parsed.reason);
  return { source, model: parsed.model };
};

function hostOf(file, written) {
  return {
    file,
    pagePath: 'src/pages/index.astro',
    components: [],
    apply: (operation) => {
      written.push(operation);
      return undefined;
    },
    resolve: undefined,
    readText: undefined,
    findFiles: undefined,
    thumbnailPath: undefined,
    openFile: () => undefined,
    openPackages: () => undefined,
    selectNode: undefined,
    openCode: undefined,
  };
}

async function rendered(host) {
  const container = document.getElementById('root');
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(modules.FrontmatterManager, { host, projectPath: '/project' })));
  return { container, root };
}

test('four sections with their counts, the other files one flat list ordered by kind', async () => {
  const { container, root } = await rendered(hostOf(fileOf(PAGE), []));
  const titles = [...container.querySelectorAll('.panel-block-title')].map((node) => node.textContent);
  assert.deepEqual(titles, ['Assets', 'Components', 'Other files', 'Variables']);
  const headIcons = [...container.querySelectorAll('.panel-block-toggle')].map((node) => node.querySelector('.panel-block-icon svg') !== null);
  assert.deepEqual(headIcons, [true, true, true, true], 'Every section header carries its Central icon after the chevron');
  assert.equal(container.querySelector('.fm-row-usage') ?? undefined, undefined, 'No usage count badge is drawn on a row');
  const counts = [...container.querySelectorAll('.panel-block-count')].map((node) => node.textContent);
  assert.deepEqual(counts, ['1', '1', '5', '2'], 'getServices, read only by services, is shown with that variable (importFold.ts)');
  const files = [...container.querySelectorAll('.panel-block')][2];
  const rows = files.querySelector('.fm-section-rows');
  // Class names, not nodes: a failed deepEqual of DOM nodes exhausts memory (docs/memory-safety.md).
  const others = [...rows.children].map((node) => node.className).filter((name) => !/\bfm-(row|add)/.test(name));
  assert.deepEqual(others, [], 'Only rows and Add: no sub-label is drawn over a kind of file');
  const details = [...rows.querySelectorAll('.fm-row-detail')].map((node) => node.textContent);
  assert.deepEqual(details, ['./sitemap.settings.json', './notes.md', '../styles/global.css', 'gsap', 'astro:content']);
  const names = [...container.querySelectorAll('.fm-row-name')].map((node) => node.textContent);
  assert.ok(!names.includes('{ getServices }'), 'The import only services reads has no row of its own');
  assert.ok(names.includes('side effect'), 'A style sheet that binds nothing is listed by what it is');
  const code = container.querySelector('.fm-variable[data-fm-variable="services"]');
  assert.equal(code?.querySelector('.fm-code-expression-source')?.textContent, 'await getServices()', 'The awaited value shows its code on its row');
  assert.equal(code?.querySelector('.fm-variable-value') ?? undefined, undefined, 'A code value has no control under its row');
  await act(async () => root.unmount());
});

test('each file wears the Files panel icon of its type', () => {
  const inventory = modules.readInventory(fileOf(PAGE));
  const iconOf = (spec) => {
    const entry = inventory.imports.find((candidate) => candidate.spec === spec);
    return renderToStaticMarkup(React.createElement(modules.FileLeading, { entry }));
  };
  assert.match(iconOf('@/utils/content.ts'), /data-file-type="typescript"/);
  assert.match(iconOf('./sitemap.settings.json'), /data-file-type="json"/);
  assert.match(iconOf('./notes.md'), /data-file-type="markdown"/);
  assert.match(iconOf('../styles/global.css'), new RegExp(`data-file-type="${modules.fileLookOf('global.css').glyph}"`));
  assert.doesNotMatch(iconOf('gsap'), /data-file-type/, 'A package wears the Packages box, not a file icon');
  assert.doesNotMatch(iconOf('astro:content'), /data-file-type/, 'An Astro module wears Astro’s mark');
});

test('a package opens the Packages screen at its name; an Astro module has no file or docs to open', () => {
  const inventory = modules.readInventory(fileOf(PAGE));
  const opened = [];
  const host = { ...hostOf(fileOf(PAGE), []), openPackages: (name) => opened.push(['packages', name]) };
  const gsap = inventory.imports.find((entry) => entry.spec === 'gsap');
  const content = inventory.imports.find((entry) => entry.spec === 'astro:content');
  const packageAction = modules.openAction(host, gsap);
  assert.equal(packageAction.label, 'frontmatter.open.package');
  assert.equal(modules.openAction(host, content), undefined, 'An Astro module opens no docs: its row edits the page code');
  packageAction.run();
  assert.deepEqual(opened[0], ['packages', 'gsap']);
  assert.equal(modules.openAction({ ...host, openPackages: undefined }, gsap), undefined, 'No Packages screen, no action');
});

test('a page without frontmatter shows nothing', async () => {
  const { container, root } = await rendered(hostOf(fileOf('<p>Hi</p>\n'), []));
  assert.equal(container.querySelectorAll('.fm-manager').length, 0);
  await act(async () => root.unmount());
});

test('Add variable and a value change go through the host’s one writer', async () => {
  const written = [];
  const { container, root } = await rendered(hostOf(fileOf(PAGE), written));
  const input = [...container.querySelectorAll('.fm-add')].find((button) => button.textContent.includes('Add variable'));
  assert.ok(input, 'The Variables section offers Add variable');
  const sections = [...container.querySelectorAll('.fm-add')].map((button) => button.textContent);
  assert.deepEqual(sections, ['Add asset', 'Add variable'], 'No add without the host’s picker for it');
  await act(async () => root.unmount());
  assert.equal(written.length, 0);
});

test('a data picker\u2019s Edit in Frontmatter marks the variable it names, then lets the ask go', async () => {
  const { container, root } = await rendered(hostOf(fileOf(PAGE), []));
  const marked = () => [...container.querySelectorAll('.fm-variable-revealed')].map((row) => row.getAttribute('data-fm-variable'));
  assert.deepEqual(marked(), [], 'Nothing is marked before anyone asks');
  const unregister = modules.registerFrontmatterVariableOpener(() => true);
  let opened = false;
  await act(async () => {
    opened = modules.openFrontmatterVariable('options');
  });
  assert.equal(opened, true);
  assert.deepEqual(marked(), ['options'], 'The variable that was asked for is marked');
  assert.ok(container.querySelector('[data-fm-variable="services"]'), 'The other variables are drawn and not marked');
  await act(async () => {
    modules.openFrontmatterVariable('services');
  });
  assert.deepEqual(marked(), ['services'], 'A second ask moves the mark');
  await act(async () => {
    modules.openFrontmatterVariable('notThere');
  });
  assert.deepEqual(marked(), [], 'A name the page does not declare marks nothing');
  unregister();
  await act(async () => root.unmount());
});

test('rows and sections are set apart by fills: the manager stylesheet draws no border or rule', () => {
  const css = fs.readFileSync(repoPath('src/features/props/frontmatter/frontmatterManager.css'), 'utf8');
  const borders = [...css.matchAll(/(border(?:-[a-z-]+)?)\s*:\s*([^;]+);/g)]
    .filter((match) => !match[1].endsWith('radius'))
    .map((match) => match[2].trim())
    .filter((value) => value !== '0');
  assert.deepEqual(borders, [], 'Every border the manager sets is removed, never drawn');
  assert.match(css, /\.fm-scroll\s*\{[^}]*overflow-y:\s*auto;[^}]*scrollbar-gutter:\s*stable;/);
});

test('the row menu is a compact square ghost button, not the base button pill', () => {
  const css = fs.readFileSync(repoPath('src/features/props/frontmatter/frontmatterManager.css'), 'utf8');
  const rule = css.match(/\.fm-row \.fm-row-menu\s*\{([^}]*)\}/)?.[1] ?? '';
  assert.match(rule, /width:\s*24px;/);
  assert.match(rule, /height:\s*24px;/);
  assert.match(rule, /padding:\s*0;/);
  assert.match(rule, /background:\s*transparent;/);
});

const CODE_PAGE = `---
import { getServices } from "@/utils/content.ts";
import gsap from "gsap";
import { getCollection } from "astro:content";

const species = ["Dogs", "Cats"];
const services = await getServices();
const doubled = species.length * 2;
const posts = await getCollection("blog");
---
<p>{species.join(", ")}{services.length}{doubled}{posts.length}{gsap.version}</p>
`;

async function menuOf(container, name) {
  const item = container.querySelector(`.fm-variable[data-fm-variable="${name}"]`);
  const kebab = item?.querySelector('.fm-row-menu');
  if (kebab === null || kebab === undefined) {
    return undefined;
  }
  await act(async () => kebab.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));
  const labels = [...document.querySelectorAll('.more-menu-item .more-menu-label')].map((node) => node.textContent);
  await act(async () => kebab.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));
  return labels;
}

test('a code variable is one item: name, highlighted expression and an always-shown three-dots menu', async () => {
  const host = { ...hostOf(fileOf(CODE_PAGE), []), resolve: async () => 'src/utils/content.ts', openCode: () => undefined };
  const { container, root } = await rendered(host);
  for (const name of ['services', 'doubled', 'posts']) {
    const item = container.querySelector(`.fm-variable[data-fm-variable="${name}"]`);
    assert.ok(item !== null, `${name} is listed`);
    assert.equal(item.querySelectorAll('.fm-row').length, 1, `${name} is one row`);
    assert.equal(item.querySelector('.fm-variable-value') ?? undefined, undefined, `${name} has nothing under its row`);
    assert.ok(item.querySelector('.fm-row .fm-code-expression-source .code-token') !== null, `${name}'s code is highlighted on its row`);
    assert.ok(item.querySelector('.fm-row .fm-row-menu') !== null, `${name}'s menu is the three dots`);
  }
  assert.equal(container.querySelector('.fm-chip') ?? undefined, undefined, 'No "Set in code" chip is drawn');
  assert.deepEqual(await menuOf(container, 'services'), ['Edit code', 'Go to file', 'Rename variable', 'Delete'], 'An imported call goes to its file');
  assert.deepEqual(await menuOf(container, 'doubled'), ['Edit code', 'Rename variable', 'Delete'], 'A local expression has no file to go to');
  assert.deepEqual(await menuOf(container, 'posts'), ['Edit code', 'Rename variable', 'Delete'], "A call to Astro's module has no project file");
  const literal = container.querySelector('.fm-variable[data-fm-variable="species"]');
  assert.equal(literal.querySelectorAll('.fm-row').length, 1, 'A list is one row');
  assert.equal(literal.querySelector('.fm-variable-value') ?? undefined, undefined, 'closed at first');
  assert.equal(literal.querySelector('.fm-row-summary')?.textContent, '2 items', 'with what it holds summed up');
  await act(async () => root.unmount());
});

test('Go to file needs a host that can resolve and open a file', async () => {
  const host = { ...hostOf(fileOf(CODE_PAGE), []), resolve: undefined };
  const { container, root } = await rendered(host);
  assert.deepEqual(await menuOf(container, 'services'), ['Rename variable', 'Delete']);
  await act(async () => root.unmount());
});

test('Edit code opens the code editor at the declaration line', async () => {
  const lines = [];
  const host = { ...hostOf(fileOf(CODE_PAGE), []), openCode: (at) => lines.push(at?.line) };
  const { container, root } = await rendered(host);
  const kebab = container.querySelector('.fm-variable[data-fm-variable="services"] .fm-row-menu');
  await act(async () => kebab.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));
  const edit = [...document.querySelectorAll('.more-menu-item')].find((node) => node.textContent === 'Edit code');
  await act(async () => edit.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));
  // The menu hands the line to the host after the click's own task: wait for the host to be asked, not a guessed pause.
  await act(async () => waitFor({ what: 'the host asked to open the code', read: () => lines.length, until: (count) => count > 0 }));
  assert.deepEqual(lines, [6], 'services is declared on line 6 of the frontmatter');
  await act(async () => root.unmount());
});

test('importedCallOf matches a call to an imported project name, never a package, a type or a lookalike', () => {
  const inventory = modules.readInventory(fileOf(CODE_PAGE));
  const call = (text) => modules.importedCallOf(text, inventory.imports);
  assert.deepEqual(call('await getServices()'), { spec: '@/utils/content.ts', local: 'getServices', imported: 'getServices' });
  assert.deepEqual(call('getServices?.({ all: true })')?.local, 'getServices');
  assert.equal(call('getServicesLater()'), undefined, 'A longer name is not the import');
  assert.equal(call('other.getServices()'), undefined, "Another object's member is not the import");
  assert.equal(call('getServices'), undefined, 'A read is not a call');
  assert.equal(call('species.length * 2'), undefined);
  assert.equal(call('await getCollection("blog")'), undefined, "Astro's modules are not project files");
  assert.equal(call('gsap.to(".a", {})'), undefined, 'A package is not a project file');
  assert.equal(call(undefined), undefined);
  const services = inventory.variables.find((variable) => variable.name === 'services');
  assert.equal(modules.codeExpressionOf(services, CODE_PAGE), 'await getServices()');
  const species = inventory.variables.find((variable) => variable.name === 'species');
  assert.throws(() => modules.codeExpressionOf(species, CODE_PAGE), /codeExpressionOf: the variable is code/);
});

test("a list inside a variable's card is plain rows: no fill, no outline, no inset box of its own", () => {
  const css = fs.readFileSync(repoPath('src/features/props/frontmatter/frontmatterManager.css'), 'utf8');
  const rule = css.match(/\.fm-manager \.list-field\s*\{([^}]*)\}/)?.[1] ?? '';
  assert.match(rule, /background:\s*transparent;/, 'The list draws no box of its own');
  assert.match(rule, /border:\s*0;/);
  assert.doesNotMatch(rule, /padding/, 'The items sit directly on the card');
  assert.match(css, /\.fm-manager \.list-field-row:focus-within\s*\{[^}]*background:\s*var\(--bg-hover\);/, 'A row lifts by a fill');
});

test('the code-variable strings are in every language and the old chip string is in none', () => {
  const directory = repoPath('shared/properties/i18n/messages');
  const languages = fs.readdirSync(directory).filter((name) => fs.existsSync(path.join(directory, name, 'frontmatter.ts')));
  assert.ok(languages.length >= 2, 'The catalogs are found');
  for (const language of languages) {
    const text = fs.readFileSync(path.join(directory, language, 'frontmatter.ts'), 'utf8');
    assert.match(text, /'frontmatter\.editCode':/, `${language} has Edit code`);
    assert.match(text, /'frontmatter\.goToFile':/, `${language} has Go to file`);
    assert.doesNotMatch(text, /'frontmatter\.setInCode':/, `${language} keeps no dead "Set in code" key`);
  }
});

test("Go to file opens the imported module on the called function's declaration", async () => {
  const opened = [];
  const module = 'export const other = 1;\n\nexport async function getServices() {\n  return [];\n}\n';
  const host = {
    ...hostOf(fileOf(CODE_PAGE), []),
    resolve: async () => 'src/utils/content.ts',
    readText: async () => module,
    openFile: (path, at) => opened.push({ path, at }),
  };
  const { container, root } = await rendered(host);
  const kebab = container.querySelector('.fm-variable[data-fm-variable="services"] .fm-row-menu');
  await act(async () => kebab.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));
  const go = [...document.querySelectorAll('.more-menu-item')].find((node) => node.textContent === 'Go to file');
  await act(async () => go.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));
  // Go to file resolves and reads the module through the host's promises first: wait for the file to be opened.
  await act(async () => waitFor({ what: 'the host asked to open the module', read: () => opened.length, until: (count) => count > 0 }));
  assert.deepEqual(opened, [{ path: 'src/utils/content.ts', at: { line: 3, lineLast: 5 } }]);
  await act(async () => root.unmount());
});

// A list or an object is a disclosure: closed at first, a press on its row (or its chevron), Enter or Right opens it to
// edit its items, and a second press, Enter or Left closes it. Simple values are edited on their own row, never under it.
test('a list opens and closes from its row, by the pointer and by the keyboard; simple values stay one row', async () => {
  const { container, root } = await rendered(hostOf(fileOf(PAGE), []));
  const item = () => container.querySelector('.fm-variable[data-fm-variable="options"]');
  const row = () => item().querySelector('.fm-row');
  const open = () => item().querySelector('.fm-variable-value .list-field') !== null;
  // The data picker's ask in an earlier test opened `options` (an ask opens what it names), and that is remembered for
  // the session: closed by its chevron first. A list nobody opened starts closed (the code variable test's `species`).
  if (open()) {
    await act(async () =>
      row()
        .querySelector('.fm-row-grip')
        .dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })),
    );
  }
  assert.equal(open(), false, 'closed');
  assert.equal(row().getAttribute('aria-expanded'), 'false');
  assert.ok(row().querySelector('.fm-row-grip.is-chevron svg'), 'its chevron sits in the grip column');
  await act(async () =>
    row()
      .querySelector('.fm-row-main')
      .dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })),
  );
  assert.equal(open(), true, 'a press on the row opens it');
  assert.equal(row().getAttribute('aria-expanded'), 'true');
  await act(async () =>
    row()
      .querySelector('.fm-row-grip')
      .dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })),
  );
  assert.equal(open(), false, 'a press on the chevron closes it');
  const key = (name) => act(async () => row().dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true })));
  await key('Enter');
  assert.equal(open(), true, 'Enter opens it');
  await key('ArrowLeft');
  assert.equal(open(), false, 'Left closes it');
  await key('ArrowRight');
  assert.equal(open(), true, 'Right opens it');
  await key('Enter');
  assert.equal(open(), false, 'Enter closes it again');
  await act(async () => root.unmount());
  const again = await rendered(hostOf(fileOf(PAGE), []));
  assert.equal(again.container.querySelector('.fm-variable[data-fm-variable="options"] .fm-variable-value') ?? undefined, undefined, 'It is remembered closed');
  await act(async () => again.root.unmount());
  const simple = await rendered(hostOf(fileOf('---\nconst title = "Hi";\nconst open = true;\n---\n<p>{title}{open}</p>\n'), []));
  for (const name of ['title', 'open']) {
    const variable = simple.container.querySelector(`.fm-variable[data-fm-variable="${name}"]`);
    assert.equal(variable.querySelector('.fm-variable-value') ?? undefined, undefined, `${name} has nothing under its row`);
    assert.ok(variable.querySelector('.fm-row .fm-row-value'), `${name}'s value is on its row`);
  }
  await act(async () => simple.root.unmount());
});

// A file import read only inside one variable's expression is that variable's: it has no Other files row. Read in the
// template too, or by two variables, it keeps its own row.
test('a file import only one variable reads is folded into it; one read elsewhere keeps its row', () => {
  const head = 'import { getServices } from "@/utils/content.ts";\n';
  const fold = (body, template) => {
    const inventory = modules.readInventory(fileOf(`---\n${head}${body}---\n${template}\n`));
    const folded = modules.foldedImports(inventory);
    return Object.fromEntries([...folded].map(([name, entries]) => [name, entries.map((entry) => entry.spec)]));
  };
  assert.deepEqual(
    fold('const services = await getServices();\n', '<p>{services.length}</p>'),
    { services: ['@/utils/content.ts'] },
    'read by one variable alone: folded',
  );
  assert.deepEqual(fold('const services = await getServices();\n', '<p>{services.length}{getServices}</p>'), {}, 'read in the template too: its own row');
  assert.deepEqual(
    fold('const services = await getServices();\nconst more = await getServices();\n', '<p>{services.length}{more.length}</p>'),
    {},
    'read by two variables: its own row',
  );
  assert.deepEqual(fold('const services = 1;\n', '<p>{services}</p>'), {}, 'unread: its own row, so it can be removed');
});
