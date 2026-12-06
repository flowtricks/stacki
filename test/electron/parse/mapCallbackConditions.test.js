// Goal: a page-builder loop whose callback is code returns its markup through a condition, and the Navigator shows
// that condition: `return Block ? <Block/> : null`, `return Block && <Block/>`, `if (!Block) return null; return
// <Block/>`, `Block ? <Block/> : <></>` and a ternary between two tags each read as the loop's code (its `const`
// kept in the callback's parts, where the Code row reads it), then one condition node with the test as written and
// both branches, an empty else included, never dropped. The source writes back byte for byte when nothing changed,
// an edited tag keeps the const and the condition around it, the marked preview builds with both Astro compilers,
// and the guard crosses the wire contract (and a malformed one is refused).
// Method: parse each form with the shipping parser (with offsets), check the tree, the spans against the file's own
// text and the round trip; edit the tag and print again; compile the marked page; send the model through
// parsePageResult. The Code row's text for each form is read the way the Navigator reads it (templateCodeRow).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parsePage, serializePage, serializePageMarked } = require('#dist/electron/parse/astroParser.js');
const { parsePageResult, parsePageNode } = require('#dist/shared/page/pageNode.js');
const { readTemplateCode } = require('#dist/shared/page/templateCode.js');

const loop = (body) =>
  `<main>\n  {home.sections.map(({ _type, ...props }) => {\n    const Block = blocks[_type as keyof typeof blocks];\n${body}\n  })}\n</main>\n`;

// Each form: the source, the condition's test, what each branch holds (tag names; [] is an empty branch) and the
// operator. `&&` has no else, as a template's `{x && <p/>}` has none.
const FORMS = {
  ternary: { body: '    return Block ? <Block {...(props as any)} /> : null;', test: 'Block', op: '?', then: ['Block'], else: [] },
  and: { body: '    return Block && <Block {...(props as any)} />;', test: 'Block', op: '&&', then: ['Block'], else: undefined },
  guard: { body: '    if (!Block) return null;\n    return <Block {...(props as any)} />;', test: '!Block', op: '?', then: [], else: ['Block'] },
  fragment: { body: '    return Block ? <Block {...(props as any)} /> : <></>;', test: 'Block', op: '?', then: ['Block'], else: ['Fragment'] },
  two: {
    body: '    return Block ? (\n      <Block {...(props as any)} />\n    ) : (\n      <p class="missing">Unknown</p>\n    );',
    test: 'Block',
    op: '?',
    then: ['Block'],
    else: ['p'],
  },
  braced: {
    body: '    if (!Block) {\n      return <></>;\n    }\n    return <Block {...(props as any)} />;',
    test: '!Block',
    op: '?',
    then: ['Fragment'],
    else: ['Block'],
  },
};

function parsed(source) {
  const result = parsePage(source, { locs: true });
  assert.equal(result.editable, true, result.reason);
  const map = result.model.nodes[0].children[0];
  assert.equal(map.kind, 'map');
  return { model: result.model, map };
}

const names = (branch) => (branch === undefined ? undefined : branch.children.map((child) => child.name));

for (const [form, expected] of Object.entries(FORMS)) {
  test(`${form}: the loop's code, then the condition with both branches`, async () => {
    const source = loop(expected.body);
    const { model, map } = parsed(source);
    assert.equal(map.children.length, 1, 'one child: the condition, never a row per item or per branch tag');
    const cond = map.children[0];
    assert.equal(cond.kind, 'cond');
    assert.equal(cond.test, expected.test);
    assert.equal(cond.op, expected.op);
    assert.deepEqual(names(cond.children[0]), expected.then);
    assert.deepEqual(names(cond.children[1]), expected.else);
    assert.equal(cond.children.length, expected.else === undefined ? 1 : 2, 'an empty else is still a branch');
    assert.equal(
      source
        .slice(cond.start, cond.end)
        .trimStart()
        .startsWith(form === 'guard' || form === 'braced' ? 'if' : expected.test),
      true,
    );
    // The const stays the loop's code, before the condition.
    assert.match(map.bodyParts[0], /const Block = blocks\[_type as keyof typeof blocks\];/);
    assert.doesNotMatch(map.bodyParts.join(''), /Block \?|Block &&|if \(/, 'the condition is the node, not code around it');
    const code = readTemplateCode(map.source, cond.guard === undefined ? 'loop' : 'guarded-loop');
    assert.equal(code?.code, 'const Block = blocks[_type as keyof typeof blocks];', 'the Code row holds the const alone');
    assert.equal(code?.shape, 'before');
    // Untouched, written back exactly.
    assert.equal(serializePage(model), source);
    // The wire contract carries it, guard included.
    const wire = parsePageResult(JSON.parse(JSON.stringify({ editable: true, model })));
    assert.equal(wire.editable, true);
    assert.deepEqual(wire.model.nodes[0].children[0].children[0].guard, cond.guard);
    // The marked preview builds with both compilers and marks every branch.
    const marked = serializePageMarked(model);
    const { transform } = await import('@astrojs/compiler');
    const result = await transform(marked, { filename: '/Blocks.astro' });
    assert.deepEqual(
      result.diagnostics.filter((diagnostic) => diagnostic.severity === 1),
      [],
    );
    const { transform: transformModern } = await import('@astrojs/compiler-rs');
    await transformModern(marked, { filename: '/Blocks.astro' });
    assert.match(marked, /avb-s:0\.0\.0\.0-->/, 'the then branch has its marker');
  });

  test(`${form}: an edited tag keeps the const and the condition`, () => {
    const { model, map } = parsed(loop(expected.body));
    const cond = map.children[0];
    const tag = cond.children.flatMap((branch) => branch.children).find((child) => child.name === 'Block');
    tag.props = { ...tag.props, title: { type: 'string', value: 'Hi' } };
    tag.attrOrder = [...tag.attrOrder, 'title'];
    delete tag.attrSource;
    delete map.source;
    delete cond.source;
    const written = serializePage(model);
    assert.match(written, /const Block = blocks\[_type as keyof typeof blocks\];/);
    assert.match(written, /title="Hi"/);
    const again = parsed(written).map.children[0];
    assert.equal(again.kind, 'cond');
    assert.equal(again.test, expected.test);
    assert.equal(again.op, expected.op);
    assert.deepEqual(names(again.children[0]), expected.then);
    assert.deepEqual(names(again.children[1]), expected.else);
  });
}

test('a guard written back as its statements, as written between the pieces', () => {
  const source = loop('    if (!Block) return null; // nothing to draw\n    return <Block {...(props as any)} />;');
  const { model, map } = parsed(source);
  const cond = map.children[0];
  assert.deepEqual(cond.guard, { open: 'if (', middle: ') return ', gap: '; // nothing to draw\nreturn ' });
  delete map.source;
  delete cond.source;
  cond.test = '!Block || !props';
  assert.match(serializePage(model), /if \(!Block \|\| !props\) return null; \/\/ nothing to draw\n {4}return <Block/);
});

test('a malformed guard is refused at the wire', () => {
  const branch = (name) => ({ kind: 'branch', id: name === 'then' ? 'n0.0' : 'n0.1', name, children: [] });
  const node = (guard) => ({ kind: 'cond', id: 'n0', op: '?', test: 'x', children: [branch('then'), branch('else')], guard });
  assert.equal(parsePageNode(node({ open: 'if (', middle: ') return ', gap: ';\nreturn ' })).kind, 'cond');
  assert.throws(() => parsePageNode(node({ open: '(', middle: ') return ', gap: ';\nreturn ' })), /a guard opens with its if/);
  assert.throws(() => parsePageNode(node({ open: 'if (', middle: ') ', gap: ';\nreturn ' })), /a guard returns early/);
  assert.throws(() => parsePageNode(node({ open: 'if (', middle: ') return ', gap: ';\n' })), /a guard returns after its early return/);
  assert.throws(() => parsePageNode(node({ open: 'if (', middle: ') return ' })), /gap/);
});

test('code between the early return and the last keeps the callback read root by root', () => {
  const { map } = parsed(loop('    if (!Block) return null;\n    const view = props;\n    return <Block {...view} />;'));
  assert.equal(map.children.length, 1);
  assert.equal(map.children[0].kind, 'component', 'no guard: the if is not right before the last return');
  assert.match(map.bodyParts[0], /if \(!Block\) return null;/);
});

test('a ternary choosing between two values is code, as in the template', () => {
  const { map } = parsed(loop('    const label = Block ? "a" : "b";\n    return <Block {...(props as any)} label={label} />;'));
  assert.equal(map.children[0].kind, 'component');
});

// An ordinary callback with several returns, as test/fixtures/editor-core/native-nodes.astro writes one: its last two
// statements read as the early-return condition too. Each branch is one returned value, so a second node beside the
// root is printed inside a fragment (the engine refuses that splice and saves the page whole: shared/engine/planTree.ts
// returnedBranch; the gesture parity sweep over test/fixtures/editor-core/callback-returns.astro holds both paths equal).
test('an ordinary multi-return callback: the guard round-trips, and a second root in a branch is wrapped', () => {
  const source =
    '<main>\n  {items.map((el) => {\n    if (!el) return null;\n    if (el.embed) return <Tag set:html={el.html} />;\n    return <Tag class="item">\n      <p>{el.text}</p>\n    </Tag>;\n  })}\n</main>\n';
  const { model, map } = parsed(source);
  assert.equal(serializePage(model), source, 'unchanged, it writes back byte for byte');
  const cond = map.children.find((child) => child.kind === 'cond');
  assert.ok(cond, 'the last two returns read as a condition');
  assert.equal(cond.test, 'el.embed');
  assert.deepEqual(names(cond.children[0]), ['Tag']);
  assert.deepEqual(names(cond.children[1]), ['Tag']);
  // Insert a paragraph before the early return's tag, as the legacy path does on the model.
  const then = cond.children[0];
  then.children.unshift({ id: 'x1', kind: 'element', name: 'p', props: {}, children: [{ id: 'x2', kind: 'text', value: 'Text' }] });
  delete map.source;
  delete cond.source;
  delete then.source;
  const printed = serializePage(model);
  assert.match(printed, /if \(el\.embed\) return <>/, 'two roots in a returned branch are one fragment');
  const reread = parsed(printed).map.children.find((child) => child.kind === 'cond');
  assert.deepEqual(names(reread.children[0]), ['Fragment'], 'the branch still holds one returned value');
  const wrapped = reread.children[0].children[0].children.filter((child) => child.kind !== 'text');
  assert.deepEqual(
    wrapped.map((child) => child.name),
    ['p', 'Tag'],
  );
  assert.deepEqual(names(reread.children[1]), ['Tag'], 'the final return is untouched');
});
