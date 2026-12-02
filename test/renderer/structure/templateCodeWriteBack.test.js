// Goal: editing markup that a loop callback returns after its own code writes
// back to the markup, and never touches the code before the return: a prop, the
// words, Duplicate, Delete, Wrap, and a move out of the loop, on a callback with
// declarations (`body`) and on one with an early return (`bodyParts`).
// Method: mount the real app over a temporary Astro page, select the node
// through the Navigator's own props, run each gesture through the captured panel
// callback, and compare the bytes on disk with the exact expected text; undo
// restores the page byte for byte after each.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { gesture, mountApp, nodeAt, select, undo } = require('../../helpers/appGestures.js');

const FRONT = ['---', 'const items = [{ title: "a", slug: "a" }];', '---'];

// The loop the owner's question is about: declarations, then the markup they feed.
const DECLARED = [
  ...FRONT,
  '<ul>',
  '  {items.map((item) => {',
  '    const label = item.title.toUpperCase();',
  '    const href = `/x/${item.slug}`;',
  '    return (',
  '      <li><a href={href}>{label}</a></li>',
  '    );',
  '  })}',
  '</ul>',
  '<p>after</p>',
  '',
].join('\n');

// A callback whose code has a return of its own before the markup's.
const EARLY = [
  ...FRONT,
  '<div>',
  '  {items.map((item) => {',
  '    if (!item.title) return null;',
  '    const t = item.title;',
  '    return <div class="row">{t}</div>;',
  '  })}',
  '</div>',
  '<p>after</p>',
  '',
].join('\n');

async function mounted(context, source, build) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-template-code-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'src/pages'), { recursive: true });
  const file = path.join(root, 'src/pages/index.astro');
  fs.writeFileSync(file, source);
  const scan = { pages: [{ name: 'index.astro', path: file, route: '/' }], components: [], layouts: [], pageFolders: [] };
  const app = await mountApp(root, { scan }, build);
  context.after(app.unmount);
  return { app, disk: () => fs.readFileSync(file, 'utf8') };
}

test('props inside a declaring callback write to the markup only', async (context) => {
  const { app, disk } = await mounted(context, DECLARED, 'template-code-props');
  const loop = nodeAt([0, 0]);
  assert.equal(loop.kind, 'map');
  await select(app, [0, 0, 0, 0]);
  await gesture(app, () => __panels.PropsPanel.onSetProp('href', { type: 'expr', value: '`/y/${item.slug}`' }));
  assert.equal(disk(), DECLARED.replace('<a href={href}>', '<a href={`/y/${item.slug}`}>'));
  await undo(app);
  assert.equal(disk(), DECLARED);
  await select(app, [0, 0, 0]);
  await gesture(app, () => __panels.PropsPanel.onSetProp('class', { type: 'string', value: 'row' }));
  assert.equal(disk(), DECLARED.replace('<li>', '<li class="row">'));
  await undo(app);
  assert.equal(disk(), DECLARED);
});

test('duplicate, wrap and delete inside a declaring callback keep its code', async (context) => {
  const { app, disk } = await mounted(context, DECLARED, 'template-code-structure');
  const anchor = () => nodeAt([0, 0, 0, 0]);
  await gesture(app, () => __panels.StructurePanel.onDuplicateNode(anchor().id));
  assert.equal(disk(), DECLARED.replace('<a href={href}>{label}</a>', '<a href={href}>{label}</a><a href={href}>{label}</a>'));
  await undo(app);
  assert.equal(disk(), DECLARED);
  await gesture(app, () => __panels.StructurePanel.onWrapNode(anchor().id, 'span'));
  assert.match(disk(), /const label = item\.title\.toUpperCase\(\);\n {4}const href = `\/x\/\$\{item\.slug\}`;/);
  assert.match(disk(), /<li><span>\s*<a href=\{href\}>\{label\}<\/a>\s*<\/span><\/li>/);
  await undo(app);
  assert.equal(disk(), DECLARED);
  await gesture(app, () => __panels.StructurePanel.onRemoveNode(anchor().id));
  assert.equal(disk(), DECLARED.replace('<a href={href}>{label}</a>', ''));
  await undo(app);
  assert.equal(disk(), DECLARED);
});

test('a move out of a declaring callback drops the bindings its code declared', async (context) => {
  const { app, disk } = await mounted(context, DECLARED, 'template-code-move');
  await gesture(app, () => __panels.StructurePanel.onMoveNode(nodeAt([0, 0, 0, 0]).id, { parentId: undefined, index: 2 }));
  // The move happens (it used to be refused as one that would break the page): the callback keeps its
  // declarations, and the moved link reads none of them outside the loop, as a moved `{item.title}` reads none.
  assert.equal(disk(), DECLARED.replace('<li><a href={href}>{label}</a></li>', '<li></li>').replace('<p>after</p>\n', '<p>after</p>\n<a>content</a>\n'));
  await undo(app);
  assert.equal(disk(), DECLARED);
});

test('edits inside a callback with an early return write to the markup only', async (context) => {
  const { app, disk } = await mounted(context, EARLY, 'template-code-early');
  const loop = nodeAt([0, 0]);
  assert.equal(loop.kind, 'map');
  assert.ok(loop.bodyParts !== undefined, 'the early return keeps the callback as code');
  await select(app, [0, 0, 0]);
  await gesture(app, () => __panels.PropsPanel.onSetProp('class', { type: 'string', value: 'item' }));
  assert.equal(disk(), EARLY.replace('<div class="row">', '<div class="item">'));
  await undo(app);
  assert.equal(disk(), EARLY);
  await gesture(app, () => __panels.StructurePanel.onWrapNode(nodeAt([0, 0, 0]).id, 'div'));
  // The code before the return keeps its lines; the wrapper opens where the root did.
  assert.equal(disk(), EARLY.replace('    return <div class="row">{t}</div>;', '    return <div>\n      <div class="row">{t}</div>\n    </div>;'));
  await undo(app);
  assert.equal(disk(), EARLY);
});

// Declarations written across lines, before a root that a wrap replaces whole.
const SPREAD = [
  ...FRONT,
  '<div>',
  '  {items.map((item) => {',
  '    const href = item.slug',
  '      ? `/x/${item.slug}`',
  '      : "/";',
  '    return (',
  '      <div class="row"><a href={href}>{item.title}</a></div>',
  '    );',
  '  })}',
  '</div>',
  '',
].join('\n');

test('wrapping a root after declarations written across lines keeps their lines', async (context) => {
  const { app, disk } = await mounted(context, SPREAD, 'template-code-spread');
  await gesture(app, () => __panels.StructurePanel.onWrapNode(nodeAt([0, 0, 0]).id, 'div'));
  const written = disk();
  // Only the markup changes: the declarations keep every line, and the loop its braces.
  assert.equal(
    written,
    SPREAD.replace(
      '      <div class="row"><a href={href}>{item.title}</a></div>\n',
      '      <div>\n        <div class="row"><a href={href}>{item.title}</a></div>\n      </div>\n',
    ),
  );
  await undo(app);
  assert.equal(disk(), SPREAD);
});

// Words inside markup that a declaring callback returns.
const WORDS = [
  ...FRONT,
  '<ul>',
  '  {items.map((item) => {',
  '    const label = item.title;',
  '    return <li><span>Read</span> {label}</li>;',
  '  })}',
  '</ul>',
  '',
].join('\n');

test('typing words inside a declaring callback writes only the words', async (context) => {
  const { app, disk } = await mounted(context, WORDS, 'template-code-words');
  const words = nodeAt([0, 0, 0, 0, 0]);
  assert.equal(words.kind, 'text');
  await select(app, [0, 0, 0, 0, 0]);
  await gesture(app, () => __panels.PropsPanel.onSetText('More'));
  assert.equal(disk(), WORDS.replace('<span>Read</span>', '<span>More</span>'));
  await undo(app);
  assert.equal(disk(), WORDS);
});
