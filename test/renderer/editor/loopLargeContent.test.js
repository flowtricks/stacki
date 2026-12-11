// A loop and its data at sizes far past what any earlier version took: dozens of
// filters and sort keys, thousands of picked or written-out items, large limits,
// long chains of declarations and deeply nested data. Nothing is refused, cut or
// asserted on (AGENTS.md rule 11), and every query written reads back whole.
//
// Run it with `node test/renderer/editor/loopLargeContent.test.js`.

const assert = require('node:assert/strict');
const load = require('../../helpers/rendererModule');
const loopQuery = load('src/editor/loopQuery.ts');
const { readLoop } = load('src/editor/loopQueryRead.ts');
const { readGroq } = load('src/editor/groqSyntax.ts');
const { parseExpression } = load('src/editor/loopSyntax.ts');
const { writtenListFields } = load('src/editor/loopLiteral.ts');
const { fieldListCode, fieldListOf } = load('src/editor/loopFieldList.ts');
const { scopeCompletions } = load('src/editor/dataSuggest.ts');
const { fromSample } = load('src/editor/dataSample.ts');

const imports = [{ name: 'getCollection', path: 'astro:content' }];
const range = (count) => Array.from({ length: count }, (_, index) => index);

const conditions = range(60).map((index) => ({ kind: 'test', field: `field${index}`, operator: 'isSet' }));
const sorts = range(20).map((index) => ({ field: `key${index}`, direction: 'ascending', order: 'text' }));
const base = loopQuery.emptyQuery({ kind: 'astro', collection: 'blog' });

// Filters, sort keys, a limit and a start round-trip.
{
  const query = { ...base, conditions, sorts, offset: 500_000, limit: 2_000_000 };
  const code = `const posts = ${loopQuery.astroQueryCode(query)};`;
  const reading = readLoop({ frontmatter: code, imports, data: 'posts' });
  assert.equal(reading.kind, 'query', JSON.stringify(reading).slice(0, 200));
  assert.equal(reading.query.conditions.length, 60);
  assert.equal(reading.query.sorts.length, 20);
  assert.equal(reading.query.offset, 500_000);
  assert.equal(reading.query.limit, 2_000_000);
}

// Thousands of picked items, with a long id among them.
{
  const selection = [...range(3000).map((index) => `entry-${index}`), 'x'.repeat(1000)];
  const code = `const posts = ${loopQuery.astroQueryCode({ ...base, selection })};`;
  const reading = readLoop({ frontmatter: code, imports, data: 'posts' });
  assert.equal(reading.kind, 'query');
  assert.deepEqual(reading.query.selection, selection);
}

// A Sanity query: many conditions, a long compared text, a start with no limit, and a query past 50,000 characters.
{
  const long = 'y'.repeat(60_000);
  const text = `*[_type == "post" && ${range(40)
    .map((index) => `defined(f${index})`)
    .join(' && ')} && title == "${long}"] | order(${range(10)
    .map((index) => `k${index} asc`)
    .join(', ')}) [200000...${loopQuery.GROQ_OPEN_END}]`;
  const reading = readGroq(text);
  assert.ok(reading !== undefined);
  assert.equal(reading.conditions.length, 41);
  assert.equal(reading.sorts.length, 10);
  assert.equal(reading.offset, 200_000);
  assert.equal(reading.limit, undefined);
  // The end earlier versions wrote for the same thing still reads as no limit.
  assert.equal(readGroq('*[_type == "post"] [5...110000]').limit, undefined);
  assert.equal(readGroq('*[_type == "post"] [0...500000]').limit, 500_000);
}

// A written-out list: every item and every field of it.
{
  const items = range(800).map((index) => `{ field${index}: ${index} }`);
  assert.equal(parseExpression(`[${items.join(', ')}]`).expression.items.length, 800);
  assert.equal(writtenListFields(`const plans = [${items.join(', ')}];`, 'plans').length, 800);
}

// A list read through a long chain of declarations still reads as its collection.
{
  const chain = ['const s0 = await getCollection("blog");', ...range(40).map((index) => `const s${index + 1} = s${index}.filter((e) => e.data.f${index});`)];
  const reading = readLoop({ frontmatter: chain.join('\n'), imports, data: 's40' });
  assert.equal(reading.kind, 'query', JSON.stringify(reading).slice(0, 200));
  assert.equal(reading.query.conditions.length, 40);
}

// A list field twenty levels inside an item.
{
  const list = { source: { kind: 'astro', collection: 'blog' }, path: range(20).map((index) => `level${index}`), follow: 'values' };
  const found = fieldListOf(`const deep = ${fieldListCode(list, 'getCollection')};`, 'deep', { astro: 'getCollection', sanity: undefined });
  assert.deepEqual(found.path, list.path);
}

// Data nested twenty levels deep is all in the tree, and a field at the bottom completes.
{
  const sample = range(20).reduceRight((inner, index) => ({ [`k${index}`]: inner }), 'bottom');
  let node = { children: fromSample(sample, 'data', 0) };
  for (const index of range(20)) {
    node = node.children.find((child) => child.key === `k${index}`);
    assert.ok(node !== undefined, `level ${index}`);
  }
  assert.equal(node.preview, '"bottom"');
  const literal = range(12).reduceRight((inner, index) => `{ a${index}: ${inner} }`, "'end'");
  const labels = scopeCompletions({ frontmatter: `const site = ${literal};` }).map((entry) => entry.label);
  assert.ok(
    labels.includes(
      `site.${range(12)
        .map((index) => `a${index}`)
        .join('.')}`,
    ),
    labels.at(-1),
  );
}

console.log('loop large content: ok');
