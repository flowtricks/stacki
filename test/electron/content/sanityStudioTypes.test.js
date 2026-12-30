// Goal: a type is named and drawn as the site's own Studio does, even where its schema is built in code: titles a
// function makes, types mapped from a list, an icon from `@sanity/icons` or the project's own component, at any depth.
// A schema that cannot run changes nothing, and none of the app's environment reaches the project's code.
// Method: a project written to a temporary folder, with this repository's packages linked in, is read through the
// same child process the app uses; the result is then laid over a document's types as a read of it would be. The
// project imports `sanity`, which is not installed: the stand-in is what answers.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoPath } = require('../../helpers/sources.js');
const { holdTemporary } = require('../../helpers/heldFolder.ts');
const { waitFor } = require('../../helpers/waitFor.js');
const { writeIsolatedInstall } = require('../../helpers/isolatedInstall.ts');
const { sanityStudioTypes, withStudioNames } = require('#dist/electron/content/sanityStudioTypes.js');
const { inferType } = require('#dist/electron/content/sanityFields.js');
const { parseRemoteType } = require('#dist/shared/properties/cmsRemoteSchema.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');

function project(context, files) {
  // The native form: Vite names modules by it, and Windows' temporary folder is often a short 8.3 name.
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-studio-types-')));
  context.after(() => removeFolder(root));
  fs.symlinkSync(repoPath('node_modules'), path.join(root, 'node_modules'), 'junction');
  for (const [file, text] of Object.entries({ 'package.json': '{"type":"module"}', ...files })) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

const SCHEMA = `import { defineType, defineArrayMember, definePlugin } from "sanity";
import { TagIcon } from "@sanity/icons/Tag";
import { Square } from "./icons.tsx";

definePlugin({ name: "unused" })();
const blocks = Object.keys(import.meta.glob("/blocks/*.txt"));
const titleOf = (file: string) => file.split("/").pop()!.replace(".txt", "").toUpperCase();

export const types = blocks.map((file) =>
  defineType({
    name: "block" + titleOf(file),
    title: titleOf(file) + (process.env.STACKI_TEST_SECRET ?? ""),
    type: "object",
    icon: file.includes("hero") ? TagIcon : Square,
    fields: [{ name: "rows", type: "array", of: [defineArrayMember({ type: "object", name: "row", title: "Table row", fields: [] })] }],
  }),
);
`;
const ICONS = `export const Square = () => (
  <svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z" fill="currentColor" /></svg>
);
`;

test('a schema built in code gives each type its title and its icon', async (context) => {
  process.env.STACKI_TEST_SECRET = 'leaked';
  context.after(() => delete process.env.STACKI_TEST_SECRET);
  const root = project(context, { 'sanity/schema.ts': SCHEMA, 'sanity/icons.tsx': ICONS, 'blocks/hero.txt': '', 'blocks/quote.txt': '' });
  const types = await sanityStudioTypes(root);
  assert.equal(types.get('blockHERO').title, 'HERO');
  assert.equal(types.get('blockQUOTE').title, 'QUOTE');
  assert.match(types.get('blockHERO').icon, /^<svg [^>]*data-sanity-icon="tag"/);
  assert.match(types.get('blockQUOTE').icon, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/, 'an image needs its namespace');
  assert.match(types.get('blockQUOTE').icon, /M4 4h16v16H4z/);
  assert.equal(types.get('row').title, 'Table row');

  // Laid over types inferred from a document, at every depth, and carried to the panel.
  const value = [{ _type: 'blockHERO', rows: [{ _type: 'row', rows: [{ _type: 'blockQUOTE' }] }] }, { _type: 'unknownBlock' }];
  const document = { fields: [{ name: 'sections', type: inferType(value) }] };
  const named = parseRemoteType(withStudioNames(document, types).fields[0].type);
  const [hero, unknown] = named.of;
  assert.equal(hero.typeTitle, 'HERO');
  assert.equal(hero.typeIcon, types.get('blockHERO').icon);
  const row = hero.fields[0].type.of[0];
  assert.equal(row.typeTitle, 'Table row');
  assert.equal(row.fields[0].type.of[0].typeTitle, 'QUOTE');
  assert.equal(unknown.typeTitle, '');
  assert.equal(unknown.typeIcon, undefined);
  assert.equal(document.fields[0].type.of[0].typeTitle, '', 'the read it came from is left as it was');
});

// With pnpm and Bun's isolated linker only what package.json names is linked: here Vite comes with Astro, and React with the
// Sanity integration, each beside its owner's real folder and neither at the top of node_modules.
test('Vite and React are found through the packages that bring them', async (context) => {
  const root = project(context, {
    'sanity/schema.ts':
      'import { defineType } from "sanity";\nimport { TagIcon } from "@sanity/icons/Tag";\ndefineType({ name: "a", title: "Tagged", icon: TagIcon });\n',
  });
  const modules = path.join(root, 'node_modules');
  fs.rmSync(modules);
  const link = (target, at) => {
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir');
  };
  writeIsolatedInstall(root, { astro: {}, '@sanity/astro': {} }, ['astro', '@sanity/astro']);
  for (const [owner, name] of [
    ['astro', 'vite'],
    ['@sanity/astro', 'react'],
    ['@sanity/astro', 'react-dom'],
  ]) {
    link(repoPath(`node_modules/${name}`), path.join(modules, '.bun', `${owner.replace('/', '+')}@1.0.0`, 'node_modules', name));
  }
  link(repoPath('node_modules/@sanity/icons'), path.join(modules, '@sanity/icons'));
  const types = await sanityStudioTypes(root);
  assert.equal(types.get('a')?.title, 'Tagged');
  assert.match(types.get('a').icon, /data-sanity-icon="tag"/);
});

test('a schema that cannot run, or a project with none, names nothing', async (context) => {
  const broken = project(context, { 'sanity/schema.ts': 'import { defineType } from "sanity";\nwindow.nothing.here;\ndefineType({ name: "a" });\n' });
  assert.equal((await sanityStudioTypes(broken)).size, 0);
  assert.equal((await sanityStudioTypes(project(context, {}))).size, 0);
});

// Windows holds the worker's cache folder for a moment after the worker has ended.
test('the types are answered though the cache folder of the read cannot be removed yet', async (context) => {
  const root = project(context, { 'sanity/schema.ts': 'import { defineType } from "sanity";\ndefineType({ name: "a", title: "Named" });\n' });
  const held = holdTemporary(context, 'stacki-sanity-types-');
  assert.equal((await sanityStudioTypes(root)).get('a')?.title, 'Named');
  const [left] = held.refused;
  assert.ok(fs.existsSync(left));
  held.release();
  await waitFor({ what: 'the cache folder is removed', read: () => fs.existsSync(left), until: (there) => !there });
});

test('an icon that is not an SVG drawing is refused at the boundary', () => {
  const type = { kind: 'object', name: 'a', fields: [], typeTitle: '', typeIcon: '<img src=x onerror=alert(1)>' };
  assert.throws(() => parseRemoteType(type), /Invalid type icon/);
});
