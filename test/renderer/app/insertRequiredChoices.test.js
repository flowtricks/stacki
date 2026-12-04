// Goal: a component placed from the Insert panel renders at once even when it has required props.
// A required prop with a known first choice and no value from its recipe or its own default starts
// on that choice: a `CollectionEntry<"clinics">` on the collection's first entry (the frontmatter's
// `getEntry` line and the binding, in the insert's own undo step), a union of words on its first
// word, a required boolean on false. An optional prop, a picture and a recipe's value are never touched.
//
// Method: the real App over a temporary project, its bridge answering the clinics collection the
// way main's content:entries does; SectionHours and a Badge (a required union, a required boolean,
// a required picture, optional props) are inserted through the palette as a designer does, the page
// read back from disk, and one undo restores its bytes. Beside it, a recipe in
// .stacki/components.json that sets the clinic and the tone wins over both first choices, and a
// collection the host cannot read leaves the prop unset rather than guessed.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { gesture, mountApp, tick, undo } = require('../../helpers/appGestures.js');
const { parsePage } = require('#dist/electron/parse/astroParser.js');
const { safeSchema } = require('#dist/electron/properties/propDefaults.js');

const PAGE = '---\nconst title = "Hours";\n---\n<main><h1>{title}</h1></main>\n';
const SOURCES = {
  SectionHours:
    '---\nimport type { CollectionEntry } from "astro:content";\ninterface Props {\n  clinic: CollectionEntry<"clinics">;\n  heading?: string;\n  note?: CollectionEntry<"clinics">;\n}\nconst { clinic } = Astro.props;\n---\n<section>{clinic.data.title}</section>\n',
  Badge:
    '---\ninterface Props {\n  tone: "info" | "warning" | "danger";\n  dismissible: boolean;\n  icon: ImageMetadata;\n  size?: "sm" | "lg";\n  label: string;\n}\nconst { tone } = Astro.props;\n---\n<span class={tone} />\n',
};
const CLINICS = {
  entries: [
    { id: 'east-austin', file: 'src/content/clinics/east-austin.md', title: 'East Austin', data: { title: 'East Austin' } },
    { id: 'round-rock', file: 'src/content/clinics/round-rock.md', title: 'Round Rock', data: { title: 'Round Rock' } },
  ],
  readOnly: false,
  collection: { name: 'clinics' },
};

function fixture(context, recipes) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-required-choices-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'src/components'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src/pages'), { recursive: true });
  const file = path.join(root, 'src/pages/index.astro');
  fs.writeFileSync(file, PAGE);
  if (recipes !== undefined) {
    fs.mkdirSync(path.join(root, '.stacki'), { recursive: true });
    fs.writeFileSync(path.join(root, '.stacki/components.json'), JSON.stringify({ version: 1, components: recipes }, undefined, 2));
  }
  const components = Object.entries(SOURCES).map(([name, source]) => {
    const componentPath = path.join(root, 'src/components', `${name}.astro`);
    fs.writeFileSync(componentPath, source);
    return { name, path: componentPath, folder: '', ...safeSchema(componentPath, root) };
  });
  const scan = { pages: [{ name: 'index.astro', path: file, route: '/' }], pageFolders: [], layouts: [], components };
  return { root, file, scan };
}

async function mount(context, setup, answer) {
  const asked = [];
  const bridge = {
    contentEntries: async (payload) => {
      asked.push(payload.name);
      return answer(payload.name);
    },
  };
  const app = await mountApp(setup.root, { scan: setup.scan }, 'insert-required-choices', { bridge });
  context.after(app.unmount);
  // The Components palette is the Insert panel a designer adds from.
  const palette = [...document.querySelectorAll('.rail-btn')].find((button) => String(button.getAttribute('aria-label')).startsWith('Components'));
  assert.ok(palette, 'the Components palette');
  await app.act(async () => {
    palette.click();
    await tick();
  });
  return { app, asked };
}

async function insert(app, name) {
  await gesture(app, async () => {
    __panels.PalettePanel.onInsert(name);
    await tick();
    await tick();
  });
}

function placed(file, name) {
  const parsed = parsePage(fs.readFileSync(file, 'utf8'), { locs: true });
  return { parsed, node: parsed.model.nodes.find((node) => node.kind === 'component' && node.name === name) };
}

test('a required collection entry starts on the first entry: its getEntry line and binding go in, and one undo takes both out', async (context) => {
  const setup = fixture(context);
  const { app, asked } = await mount(context, setup, (name) => (name === 'clinics' ? CLINICS : { entries: [] }));
  await insert(app, 'SectionHours');
  const source = fs.readFileSync(setup.file, 'utf8');
  const { node } = placed(setup.file, 'SectionHours');
  assert.ok(node, 'SectionHours was inserted');
  assert.deepEqual(asked, ['clinics'], 'only the required entry’s collection is read, once');
  assert.deepEqual(node.props.clinic, { type: 'expr', value: 'clinicsEastAustin' });
  assert.equal(node.props.note, undefined, 'an optional entry is left unset');
  assert.equal(node.props.heading, undefined, 'an optional word is left unset');
  assert.match(source, /import \{ getEntry \} from 'astro:content';/);
  assert.match(source, /const clinicsEastAustin = await getEntry\('clinics', 'east-austin'\); \/\/ stacki:query/);
  assert.match(source, /const title = "Hours";/, 'the page’s own frontmatter stays');
  await undo(app);
  assert.equal(fs.readFileSync(setup.file, 'utf8'), PAGE, 'the insert, its import, its getEntry line and its binding are one undo step');
});

test('a required union starts on its first word and a required boolean on false; a picture and words are left for the designer', async (context) => {
  const setup = fixture(context);
  const { app, asked } = await mount(context, setup, () => CLINICS);
  await insert(app, 'Badge');
  const { node } = placed(setup.file, 'Badge');
  assert.ok(node);
  assert.deepEqual(asked, [], 'no collection is read for a component without an entry');
  assert.deepEqual(node.props.tone, { type: 'string', value: 'info' });
  assert.deepEqual(node.props.dismissible, { type: 'expr', value: 'false' });
  assert.equal(node.props.icon, undefined, 'a picture is never guessed');
  assert.equal(node.props.label, undefined, 'free words have no first choice');
  assert.equal(node.props.size, undefined, 'an optional union is untouched');
  assert.doesNotMatch(fs.readFileSync(setup.file, 'utf8'), /getEntry/);
});

test('a recipe’s value wins over the first choice, and an unreadable collection leaves the prop unset', async (context) => {
  const recipes = {
    'src/components/SectionHours.astro': { props: { heading: 'Our hours' }, literals: { clinic: '[]' } },
    'src/components/Badge.astro': { props: { tone: 'danger' } },
  };
  const setup = fixture(context, recipes);
  const { app } = await mount(context, setup, () => CLINICS);
  await insert(app, 'SectionHours');
  await insert(app, 'Badge');
  const hours = placed(setup.file, 'SectionHours').node;
  const badge = placed(setup.file, 'Badge').node;
  assert.deepEqual(hours.props.clinic, { type: 'expr', value: '[]' }, 'the recipe’s code stands, whatever it is');
  assert.deepEqual(hours.props.heading, { type: 'string', value: 'Our hours' });
  assert.deepEqual(badge.props.tone, { type: 'string', value: 'danger' });
  assert.deepEqual(badge.props.dismissible, { type: 'expr', value: 'false' }, 'a prop the recipe leaves out still starts on its first choice');
  assert.doesNotMatch(fs.readFileSync(setup.file, 'utf8'), /getEntry/);
});

test('a collection the host cannot read leaves the required entry unset, never guessed', async (context) => {
  const bare = fixture(context);
  const unreadable = await mount(context, bare, () => {
    throw new Error('no such collection');
  });
  await insert(unreadable.app, 'SectionHours');
  const lone = placed(bare.file, 'SectionHours').node;
  assert.ok(lone);
  assert.equal(lone.props.clinic, undefined);
});
