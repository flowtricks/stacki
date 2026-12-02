// Goal: the code a template runs inside its markup is read exactly where Astro allows it, in a function body, and
// nowhere else: a loop's callback and an expression's function (an IIFE, a `.then` callback) give the statements
// before their markup, the span those statements occupy, and the names they declare with a cheap kind; markup
// written first, a callback written as an expression, a template literal that only looks like markup and text past
// the limits give nothing; early and multiple returns say `around`, never a wrong span. Typed declarations of every
// form carry the type they are written with, and malformed ones leave a Code row that offers no names.
// Method: parse fixture pages with the shipping Astro parser (with offsets), take each loop's source and each
// expression's text from the model as the Navigator does, and read them; every span is checked against the file's
// own text at the node's offset. Then the bounds, garbage text and the cache, straight against the reader.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePage } from '#dist/electron/parse/astroParser.js';
import type { ParserNode } from '#dist/electron/parse/astroParserTypes.js';
import { TEMPLATE_CODE_LIMITS, readTemplateCode, type TemplateCode } from '#dist/shared/page/templateCode.js';
import { LIMITS } from '#dist/shared/core/limits.js';

const FRONT = '---\nconst items = [{ title: "a", slug: "a" }];\nconst cond = true;\nconst posts = Promise.resolve(items);\n---\n';

function nodesOf(body: string): { readonly source: string; readonly nodes: readonly ParserNode[] } {
  const source = FRONT + body;
  const result = parsePage(source, { locs: true });
  assert.ok(result.editable, 'the fixture parses');
  return { source, nodes: result.model.nodes };
}

function all(nodes: readonly ParserNode[], depth = 0): readonly ParserNode[] {
  assert.ok(depth <= LIMITS.treeDepthMax);
  return nodes.flatMap((node) => [node, ...all(node.children ?? [], depth + 1)]);
}

// The first node of `kind` in the page, its code read as the Navigator reads it, and the span checked on the file.
function codeOf(body: string, kind: 'map' | 'function' | 'expr'): TemplateCode | undefined {
  const { source, nodes } = nodesOf(body);
  const node = all(nodes).find((entry) => entry.kind === kind);
  assert.ok(node, `the fixture has a ${kind}`);
  const text = kind === 'expr' ? node.value : node.source;
  assert.ok(text !== undefined, 'the node keeps its text');
  const code = readTemplateCode(text, kind === 'map' ? 'loop' : 'expression');
  if (code !== undefined) {
    assert.ok(node.start !== undefined, 'a located parse places the node');
    // A branch's value is written back inside braces it does not have in the file (`? (() => …)() :`): its text
    // starts one character before its place there. Every other node's text is the file's.
    const at = source.startsWith(text, node.start) ? node.start : node.start - 1;
    assert.equal(source.slice(at + code.from, at + code.to), code.code, 'the span is the code in the file');
  }
  return code;
}

const names = (code: TemplateCode | undefined) => code?.names.map((entry) => `${entry.name}:${entry.kind}`);

test('a loop written as markup has no code, and is not even parsed for it', () => {
  assert.equal(codeOf('<ul>{items.map((item) => (<li>{item.title}</li>))}</ul>\n', 'map'), undefined);
  assert.equal(codeOf('<ul>{items.map((item) => <li>{item.title}</li>)}</ul>\n', 'map'), undefined);
  assert.equal(readTemplateCode('{items.map((item) => (<li/>))}', 'loop'), undefined);
});

test('declarations before a loop’s markup are its code, with what each declares', () => {
  const code = codeOf(
    '<ul>\n  {items.map((item) => {\n    const label = item.title.toUpperCase();\n    const href = `/x/${item.slug}`;\n    return (\n      <li><a href={href}>{label}</a></li>\n    );\n  })}\n</ul>\n',
    'map',
  );
  assert.equal(code?.code, 'const label = item.title.toUpperCase();\n    const href = `/x/${item.slug}`;');
  assert.deepEqual(names(code), ['label:text', 'href:text']);
  assert.equal(code?.shape, 'before');
});

test('a body returning its markup first has no code row', () => {
  assert.equal(codeOf('<ul>{items.map((item) => { return <li>{item.title}</li>; })}</ul>\n', 'map'), undefined);
});

test('every callback shape keeps its code honest', () => {
  const twoRoots = codeOf('<ul>{items.map((item) => { const label = item.title; return (<><li>{label}</li><li>b</li></>); })}</ul>\n', 'map');
  assert.deepEqual(names(twoRoots), ['label:value']);
  assert.equal(twoRoots?.shape, 'before');
  // An early return is code before the markup: it is shown, and the markup after it is the loop's.
  const early = codeOf('<ul>{items.map((item) => { if (!item.title) return null; const t = item.title; return <li>{t}</li>; })}</ul>\n', 'map');
  assert.equal(early?.code, 'if (!item.title) return null; const t = item.title;');
  assert.equal(early?.shape, 'before');
  // Two returns of markup: the code before the first, and `around`, so the row says code chooses the markup.
  const multiple = codeOf('<ul>{items.map((item) => { const t = item.title; if (t) { return <li>{t}</li>; } return <p>none</p>; })}</ul>\n', 'map');
  assert.equal(multiple?.code, 'const t = item.title;');
  assert.equal(multiple?.shape, 'around');
  const destructured = codeOf(
    '<ul>{items.map(({ title, slug }, index) => { const href = `/x/${slug}`; return <li data-i={index}><a href={href}>{title}</a></li>; })}</ul>\n',
    'map',
  );
  assert.deepEqual(names(destructured), ['href:text']);
  const typed = codeOf(
    '<ul>{items.map((item: { title: string }) => { const label: string = item.title as string; const n: number[] = []; return <li>{label}</li>; })}</ul>\n',
    'map',
  );
  assert.deepEqual(names(typed), ['label:text', 'n:list']);
  const asynchronous = codeOf('<ul>{items.map(async (item) => { const label = await Promise.resolve(item.title); return <li>{label}</li>; })}</ul>\n', 'map');
  assert.deepEqual(names(asynchronous), ['label:value']);
  // The loop's callback is the outer `.map`'s, never the `.filter`'s before it.
  const chained = codeOf('<ul>{items.filter((i) => { return i.title; }).map((i) => { const t = i.title; return <li>{t}</li>; })}</ul>\n', 'map');
  assert.equal(chained?.code, 'const t = i.title;');
});

test('patterns, literals and kinds', () => {
  const code = readTemplateCode(
    '{items.map((item) => { const { a, b: c, d = 1 } = item; let [e, ...f] = item.list; const n = 3; const s = "x"; const on = true; const o = { k: 1 }; const l = item.list.length; const j = item.list.join(", "); const k = item.constructor(); return <li/>; })}',
    'loop',
  );
  assert.deepEqual(names(code), [
    'a:value',
    'c:value',
    'd:value',
    'e:value',
    'f:value',
    'n:number',
    's:text',
    'on:boolean',
    'o:object',
    'l:number',
    'j:text',
    'k:value',
  ]);
  assert.equal(code?.names.find((entry) => entry.name === 's')?.value, '"x"');
  assert.equal(code?.names.find((entry) => entry.name === 'l')?.value, undefined, 'only a literal keeps its text');
});

test('a template literal that only looks like markup is code, and set:html is no code at all', () => {
  const literal = codeOf('<ul>{items.map((item) => { const s = `<b>${item.title}</b> {not code}`; return <li set:html={s} />; })}</ul>\n', 'map');
  assert.equal(literal?.code, 'const s = `<b>${item.title}</b> {not code}`;');
  assert.deepEqual(names(literal), ['s:text']);
  const { nodes } = nodesOf('<Fragment set:html={`<b>${items.length}</b>`} />\n');
  assert.ok(
    all(nodes).every((node) => node.kind !== 'expr' && node.kind !== 'map'),
    'set:html is an attribute, not code',
  );
});

test('a function the template calls is code before its markup, with what it declares', () => {
  assert.deepEqual(names(codeOf('<div>{(() => { const x = items.length; return <p>{x}</p>; })()}</div>\n', 'function')), ['x:number']);
  assert.deepEqual(names(codeOf('<div>{(function () { const x = 2; return <p>{x}</p>; })()}</div>\n', 'function')), ['x:number']);
  assert.deepEqual(names(codeOf('<div>{cond && (() => { const y = 3; return <p>{y}</p>; })()}</div>\n', 'function')), ['y:number']);
  assert.deepEqual(names(codeOf('<div>{cond ? (() => { const y = "a"; return <p>{y}</p>; })() : <span>no</span>}</div>\n', 'function')), ['y:text']);
  assert.deepEqual(names(codeOf('<div>{await posts.then((list) => { const n = list.length; return <p>{n}</p>; })}</div>\n', 'function')), ['n:number']);
  // Nested: a loop inside an IIFE inside a condition. The expression's code is the IIFE's, before its markup.
  const nested = codeOf(
    '<div>{cond && (() => { const top = items.slice(0, 2); return <ul>{top.map((item) => { const t = item.title; return <li>{t}</li>; })}</ul>; })()}</div>\n',
    'function',
  );
  assert.equal(nested?.code, 'const top = items.slice(0, 2);');
  // Markup a function does not return where it stands (a declaration, a push in a loop) keeps the expression one
  // node, which still reads as code with what it declares.
  assert.deepEqual(names(codeOf('<div>{(() => { const n = 1; const el = <p/>; return <div>{el}</div>; })()}</div>\n', 'expr')), ['n:number']);
  // A function that draws no markup is not this code: a value computed in place stays an expression.
  assert.equal(readTemplateCode('{(() => { const x = 1; return x + 1; })()}', 'expression'), undefined);
  assert.equal(readTemplateCode('{label}', 'expression'), undefined);
});

test('the bounds hold, garbage never throws, and the cache stays bounded', () => {
  const long = `{items.map((item) => { const a = "${'x'.repeat(TEMPLATE_CODE_LIMITS.sourceCharsMax)}"; return <li/>; })}`;
  assert.equal(readTemplateCode(long, 'loop'), undefined, 'past the source bound nothing is read');
  const many = Array.from({ length: TEMPLATE_CODE_LIMITS.namesMax + 10 }, (_, index) => `const n${index} = ${index};`).join(' ');
  assert.equal(readTemplateCode(`{items.map((item) => { ${many} return <li/>; })}`, 'loop')?.names.length, TEMPLATE_CODE_LIMITS.namesMax);
  const statements = Array.from({ length: TEMPLATE_CODE_LIMITS.statementsMax + 1 }, () => 'f();').join(' ');
  assert.equal(readTemplateCode(`{items.map((item) => { ${statements} return <li/>; })}`, 'loop'), undefined, 'past the statement bound nothing is read');
  for (const garbage of ['{=> {', '{items.map((x) => { const = ; return <</li>; })}', '{function', '{(() => { return <p>; })()}', '']) {
    assert.doesNotThrow(() => readTemplateCode(garbage, 'loop'));
    assert.doesNotThrow(() => readTemplateCode(garbage, 'expression'));
  }
  for (let index = 0; index < TEMPLATE_CODE_LIMITS.cacheEntriesMax + 20; index++) {
    assert.equal(readTemplateCode(`{items.map((item) => { const v${index} = 1; return <li/>; })}`, 'loop')?.names[0]?.name, `v${index}`);
  }
});

// Every typed declaration form, in a loop's callback, an IIFE and a conditional's callback.
const TYPED = [
  'const x: Foo = make();',
  'let y: string[] = [];',
  'const { a, b: c }: Props = props;',
  'const z = foo as Bar;',
  'const w = <T,>(v: T) => v;',
  'const s = { k: 1 } satisfies Record<string, number>;',
  'const m: Map<string, Array<number>> = new Map();',
  'let q!: number;',
  'const [e, f]: [number, string] = pair;',
  'using r = open();',
  'await using t = open();',
].join(' ');
const TYPED_NAMES = [
  'x:value:Foo',
  'y:list:string[]',
  'a:value:Props["a"]',
  'c:value:Props["b"]',
  'z:value:Bar',
  'w:value:',
  's:value:Record<string, number>',
  'm:value:Map<string, Array<number>>',
  'q:number:number',
  'e:value:',
  'f:value:',
  'r:value:',
  't:value:',
];
const typedNames = (code: TemplateCode | undefined) => code?.names.map((entry) => `${entry.name}:${entry.kind}:${entry.type ?? ''}`);

test('typed declarations are read with the type they are written with, wherever the code is', () => {
  const loop = codeOf(`<ul>{items.map(async (item) => { ${TYPED} return <li>{x}</li>; })}</ul>\n`, 'map');
  assert.deepEqual(typedNames(loop), TYPED_NAMES);
  const iife = codeOf(`<div>{(async () => { ${TYPED} return <p>{x}</p>; })()}</div>\n`, 'function');
  assert.deepEqual(typedNames(iife), TYPED_NAMES);
  const conditional = codeOf(`<div>{cond && (async () => { ${TYPED} return <p>{x}</p>; })()}</div>\n`, 'function');
  assert.deepEqual(typedNames(conditional), TYPED_NAMES);
  // A written type wins over the initializer's kind: a list asserted to be text is text.
  assert.deepEqual(typedNames(readTemplateCode('{items.map((i) => { const t = [1] as unknown as string; const n: number = "3"; return <li/>; })}', 'loop')), [
    't:text:string',
    'n:number:number',
  ]);
});

test('malformed typed declarations never crash and leave a generic Code row with no names', () => {
  for (const broken of ['const x: = 1;', 'const : Foo = 2;', 'let y: string[ = [];', 'const z: Map<string = new Map();', 'const { a }: = b;']) {
    const loop = readTemplateCode(`{items.map((item) => { ${broken} return <li/>; })}`, 'loop');
    assert.ok(loop !== undefined, `${broken} still shows as code`);
    assert.deepEqual(loop.names, [], `${broken} offers no names`);
    const expression = readTemplateCode(`{(() => { ${broken} return <p/>; })()}`, 'expression');
    assert.deepEqual(expression?.names, [], `${broken} offers no names in an expression`);
  }
});
