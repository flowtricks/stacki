// Goal: choosing one of the project's SVG files in the quick insert search writes its import and `<Name />` as one undo
// step, selects the new node, and names it well: PascalCase, valid from any file name, never a name that is taken, and
// never a second import of a file the page already has. The list offers what Astro can import: files under src/, not
// public/, in a project whose own Astro is 5.7 or later. `<svg>` itself goes in with a shape to see.
//
// Methodology: the real App in jsdom over a real document host (test/helpers/appGestures.js) on a small project written
// to a temporary folder. The bridge answers the asset listing, import paths and import resolution with main's own code,
// so the files written are the ones the app would write. Picks are made in the real palette, by typing and
// clicking a row, and results are read back from the page file. Waits are on observable state, never wall-clock.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { gesture, mountApp, nodeAt, tick, undo } = require('../../helpers/appGestures.js');
const { waitFor } = require('../../helpers/waitFor.js');
const { componentImportPaths } = require('#dist/electron/properties/componentImports.js');
const { listProjectAssets } = require('#dist/electron/project/assetFiles.js');
const { resolveImport } = require('#dist/electron/content/cmsRefs.js');

const PAGE = '<main>\n  <p>One</p>\n</main>\n';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M2 2h20v20H2z" /></svg>\n';

function fixture(context, { page = PAGE, astro = '7.0.0', svgs = ['src/assets/icons/arrow-left.svg'], alias = false }) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-insert-svg-')));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  write('src/pages/index.astro', page);
  write('src/components/Logo.astro', '<b>Logo</b>\n');
  if (alias) {
    write('tsconfig.json', '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }\n');
  }
  for (const file of svgs) {
    write(file, SVG);
  }
  if (astro !== 'not installed') {
    write('node_modules/astro/package.json', JSON.stringify({ name: 'astro', version: astro }));
  }
  const file = path.join(root, 'src/pages/index.astro');
  const component = { name: 'Logo', path: path.join(root, 'src/components/Logo.astro'), folder: '', schema: [], slots: [] };
  const scan = { pages: [{ name: 'index.astro', path: file, route: '/' }], pageFolders: [], layouts: [], components: [component] };
  const bridge = {
    listAssets: async () => listProjectAssets(root),
    importPathFor: async (input) => componentImportPaths(input),
    resolveImport: async ({ projectPath, fromFile, spec }) => ({ path: resolveImport(projectPath, fromFile, spec) ?? undefined }),
  };
  return { root, file, scan, bridge, page: () => fs.readFileSync(file, 'utf8') };
}

async function open(context, options) {
  const setup = fixture(context, options);
  const app = await mountApp(setup.root, { scan: setup.scan }, 'insert-svg-file', { bridge: setup.bridge });
  context.after(app.unmount);
  // Scrolling the highlighted row into view is the browser's; jsdom has no layout to scroll.
  app.window.HTMLElement.prototype.scrollIntoView = () => {};
  const rows = () => [...document.querySelectorAll('.insert-palette .insert-item')];
  const labelOf = (row) => row.querySelector('.insert-item-label').textContent;
  // The palette on its All tab, searched for `query`.
  const search = async (query) => {
    if (document.querySelector('.insert-palette') === null) {
      await app.act(async () => {
        document.dispatchEvent(new app.window.KeyboardEvent('keydown', { key: 'f', metaKey: true, bubbles: true }));
        await tick();
      });
    }
    const input = document.querySelector('.insert-palette input');
    assert.ok(input, 'the palette is open');
    await app.act(async () => {
      Object.getOwnPropertyDescriptor(app.window.HTMLInputElement.prototype, 'value').set.call(input, query);
      input.dispatchEvent(new app.window.Event('input', { bubbles: true }));
      await tick();
    });
  };
  // React draws what arrived when an act ends, so each look is an act of its own: one act around the whole wait would
  // hold back the very change it waits for.
  const shown = (what, look, until) =>
    waitFor({
      what,
      read: async () => {
        await app.act(() => tick());
        return look();
      },
      until,
    });
  // Clicks the row an item is listed as, once it is listed: an SVG file by its name and folder, a tag by its label.
  const pick = async (label, folder) => {
    await search(label);
    const row = () =>
      rows().find((entry) => labelOf(entry) === label && (folder === undefined || entry.querySelector('.insert-item-sub')?.textContent === folder));
    await shown(`${label} is listed`, row, (found) => found !== undefined);
    const before = setup.page();
    await gesture(app, async () => {
      row().dispatchEvent(new app.window.MouseEvent('click', { bubbles: true }));
      await tick();
    });
    await shown(`${label} is written`, setup.page, (page) => page !== before);
  };
  return { ...setup, app, search, shown, pick, labels: () => rows().map(labelOf) };
}

const importsOf = (page) => page.split('\n').filter((line) => line.startsWith('import '));

test('a picked SVG file writes its import and its component as one undo step, and is selected', async (context) => {
  const project = await open(context, {});
  await project.pick('arrow-left.svg', 'assets/icons');
  assert.deepEqual(importsOf(project.page()), ["import ArrowLeft from '../assets/icons/arrow-left.svg';"]);
  assert.match(project.page(), /<ArrowLeft \/>/);
  const node = nodeAt([0, 1]);
  assert.equal(node.name, 'ArrowLeft');
  assert.equal(node.astroAsset, true, "it reads as Astro's own component, with no .astro file to open");
  assert.equal(__panels.StructurePanel.selectedId, node.id);
  await undo(project.app);
  assert.equal(project.page(), PAGE, 'one undo takes the import and the node');
  assert.equal(fs.readFileSync(path.join(project.root, 'src/assets/icons/arrow-left.svg'), 'utf8'), SVG, 'the file itself is never written');
});

test("the import follows the project's own style: its alias when it has one", async (context) => {
  const page = "---\nimport Logo from '@/components/Logo.astro';\n---\n<main>\n  <Logo />\n</main>\n";
  const project = await open(context, { page, alias: true });
  await project.pick('arrow-left.svg', 'assets/icons');
  assert.ok(importsOf(project.page()).includes("import ArrowLeft from '@/assets/icons/arrow-left.svg';"), project.page());
});

test('an SVG the page already imports is used again, whichever way its path is written', async (context) => {
  const page = "---\nimport Mark from '@/assets/icons/arrow-left.svg';\n---\n<main>\n  <p>One</p>\n</main>\n";
  const project = await open(context, { page, alias: true });
  await project.pick('arrow-left.svg', 'assets/icons');
  assert.equal(importsOf(project.page()).length, 1, project.page());
  assert.match(project.page(), /<Mark \/>/);
});

test('a file name that clashes with a component, a global or an import, or starts with a digit, still gets a valid name', async (context) => {
  const page = '---\nimport arrowLeft from \'../assets/icons/arrow-left.svg\';\n---\n<main>\n  <img src={arrowLeft.src} alt="" />\n</main>\n';
  const svgs = ['src/assets/icons/arrow-left.svg', 'src/assets/404.svg', 'src/assets/logo.svg', 'src/assets/map.svg', 'src/other/404.svg'];
  const project = await open(context, { page, svgs });
  for (const file of svgs) {
    await project.pick(path.posix.basename(file), path.posix.dirname(file).replace(/^src\//, ''));
  }
  assert.deepEqual(importsOf(project.page()).sort(), [
    "import ArrowLeft from '../assets/icons/arrow-left.svg';",
    "import LogoSvg from '../assets/logo.svg';",
    "import MapSvg from '../assets/map.svg';",
    "import Svg404 from '../assets/404.svg';",
    "import Svg404Svg from '../other/404.svg';",
    "import arrowLeft from '../assets/icons/arrow-left.svg';",
  ]);
});

test('files of public/, and every file in a project whose Astro cannot import SVG components, are not offered', async (context) => {
  const svgs = ['public/favicon.svg', 'src/assets/a.svg', 'src/assets/photo.svg.png'];
  const current = await open(context, { svgs });
  await current.search('svg');
  await current.shown('the SVG files are listed', current.labels, (labels) => labels.length > 1);
  assert.deepEqual(current.labels(), ['<svg>', 'a.svg']);
  await current.app.unmount();
  for (const astro of ['5.6.2', 'not installed']) {
    const older = await open(context, { svgs, astro });
    let answered = false;
    window.avb.listAssets = async () => {
      const listing = await older.bridge.listAssets();
      answered = true;
      return listing;
    };
    await older.search('svg');
    await older.shown(
      'the listing was read',
      () => answered,
      (value) => value,
    );
    await older.app.act(() => tick());
    assert.deepEqual(older.labels(), ['<svg>'], `Astro ${astro}`);
    await older.app.unmount();
  }
});

test('a picked <svg> goes in with a shape that follows the text color, sized in rem', async (context) => {
  const project = await open(context, {});
  await project.pick('<svg>');
  const written = project.page();
  assert.match(written, /<svg viewBox="0 0 24 24" width="1\.5rem" height="1\.5rem" fill="currentColor">/);
  assert.match(written, /<circle cx="12" cy="12" r="10" \/>/);
  assert.doesNotMatch(written, /px/);
  const node = nodeAt([0, 1]);
  assert.equal(node.name, 'svg');
  assert.equal(node.children[0].name, 'circle');
  assert.equal(__panels.StructurePanel.selectedId, node.id);
  await undo(project.app);
  assert.equal(project.page(), PAGE);
});
