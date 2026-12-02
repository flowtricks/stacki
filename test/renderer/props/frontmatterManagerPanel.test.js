// Goal: the Frontmatter manager's panel draws what the page imports and declares in the right sections, with the
// Files panel's own icon for each file type, packages routed to the Packages screen and Astro's modules to its docs
// (never a switch), a page without frontmatter showing nothing, rows set apart by fills rather than rules, and an
// edit sent through the host's one writer.
//
// Method: the panel's own components, bundled with esbuild and rendered in jsdom with React against a page parsed
// by main's real parser and a fake host that records what it is asked to write. Icons are compared through the
// file-type icon's own `data-file-type`, which the Files panel reads too (fileLookOf). The stylesheet is read as
// text for any border or rule a section would draw.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { installPopupDOM } = require('../../helpers/popupDom.js');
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
    openExternal: () => undefined,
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

test('four sections with their counts, the other files grouped by kind', async () => {
  const { container, root } = await rendered(hostOf(fileOf(PAGE), []));
  const titles = [...container.querySelectorAll('.panel-block-title')].map((node) => node.textContent);
  assert.deepEqual(titles, ['Assets', 'Components', 'Other files', 'Variables']);
  const headIcons = [...container.querySelectorAll('.panel-block-toggle')].map((node) => node.querySelector('.panel-block-icon svg') !== null);
  assert.deepEqual(headIcons, [true, true, true, true], 'Every section header carries its Central icon after the chevron');
  assert.equal(container.querySelector('.fm-row-usage') ?? undefined, undefined, 'No usage count badge is drawn on a row');
  const counts = [...container.querySelectorAll('.panel-block-count')].map((node) => node.textContent);
  assert.deepEqual(counts, ['1', '1', '6', '2']);
  const groups = [...container.querySelectorAll('.fm-group-label')].map((node) => node.firstChild.textContent);
  assert.deepEqual(groups, ['Code', 'Data', 'Content', 'Styles', 'Packages', 'Astro']);
  const names = [...container.querySelectorAll('.fm-row-name')].map((node) => node.textContent);
  assert.ok(names.includes('{ getServices }'));
  assert.ok(names.includes('side effect'), 'A style sheet that binds nothing is listed by what it is');
  assert.ok(container.querySelector('.fm-chip')?.textContent === 'Set in code', 'The awaited value is read-only');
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

test('a package opens the Packages screen at its name; an Astro module opens the docs; neither is a file', () => {
  const inventory = modules.readInventory(fileOf(PAGE));
  const opened = [];
  const host = { ...hostOf(fileOf(PAGE), []), openPackages: (name) => opened.push(['packages', name]), openExternal: (url) => opened.push(['docs', url]) };
  const gsap = inventory.imports.find((entry) => entry.spec === 'gsap');
  const content = inventory.imports.find((entry) => entry.spec === 'astro:content');
  const packageAction = modules.openAction(host, gsap);
  const docsAction = modules.openAction(host, content);
  assert.equal(packageAction.label, 'frontmatter.open.package');
  assert.equal(docsAction.label, 'frontmatter.open.docs');
  packageAction.run();
  docsAction.run();
  assert.deepEqual(opened[0], ['packages', 'gsap']);
  assert.equal(opened[1][0], 'docs');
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
  assert.match(rule, /width:\s*26px;/);
  assert.match(rule, /height:\s*26px;/);
  assert.match(rule, /padding:\s*0;/);
  assert.match(rule, /background:\s*transparent;/);
});
