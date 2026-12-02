// Goal: the rich preview's reader turns a rich-text value into the few node
// kinds a one-line preview draws (marks, breaks, images, chips, words), keeps
// the plain words for a tooltip, and never lets anything from the value become
// behaviour: scripts, styles and frames vanish with their contents, handler
// attributes are never kept, and a `javascript:` address is never a link.
// Every bound holds: input length, node count and nesting depth.
//
// Method: the pure functions of src/ui/richPreview/richPreviewModel.ts and
// richPreviewTokens.ts, bundled by the app's bundler, on small values and on
// the negative space (unclosed and stray tags, tags cut off by the end, huge
// input, deep nesting, broken entities). A compact notation (`show`) writes a
// tree as text so each expectation reads as one line.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const load = require('../../helpers/rendererModule');
const { RICH_PREVIEW_LIMITS, hasRichMarkup, richPreviewOf } = load('src/ui/richPreview/richPreviewModel.ts');
const { decodeEntities, previewTokens } = load('src/ui/richPreview/richPreviewTokens.ts');

// A tree as text: marks as `italic(…)`, a break as `⏎`, an image as `[img:alt]`, a chip as `<Name>`.
function show(nodes, depth = 0) {
  assert.ok(depth <= RICH_PREVIEW_LIMITS.depthMax, 'show: the tree is within the depth bound');
  return nodes
    .map((node) => {
      switch (node.kind) {
        case 'text':
          return node.text;
        case 'mark':
          return `${node.mark}(${show(node.children, depth + 1)})`;
        case 'break':
          return '⏎';
        case 'image':
          return `[img:${node.alt}]`;
        case 'chip':
          return `<${node.name}>`;
        default:
          throw new Error(`unknown node ${JSON.stringify(node)}`);
      }
    })
    .join('');
}
const read = (source) => show(richPreviewOf(source).nodes);
const plain = (source) => richPreviewOf(source).plain;

test('inline formatting becomes marks', () => {
  assert.equal(read('every pet gets a <em>proper</em> hello'), 'every pet gets a italic(proper) hello');
  assert.equal(read('<strong>a</strong><b>b</b><i>c</i><u>d</u><s>e</s><del>f</del>'), 'bold(a)bold(b)italic(c)underline(d)strike(e)strike(f)');
  assert.equal(read('x<sup>2</sup> H<sub>2</sub>O <code>npm i</code>'), 'xsup(2) Hsub(2)O code(npm i)');
  assert.equal(read('<em>very <strong>nested</strong> words</em>'), 'italic(very bold(nested) words)');
  assert.equal(plain('every pet gets a <em>proper</em> hello'), 'every pet gets a proper hello');
});

test('span and other plain inline wrappers read as their words', () => {
  assert.equal(read('<span class="x" style="color:red">plain</span> <mark>hi</mark> <small>s</small>'), 'plain hi s');
});

test('a break is a mark of its own and a new line in the plain words', () => {
  assert.equal(read('one<br>two<br/>three<BR />four'), 'one⏎two⏎three⏎four');
  assert.equal(plain('one<br> two'), 'one\ntwo');
});

test('blocks flatten into one line with a space between them', () => {
  assert.equal(read('<p>First</p><p>Second</p>'), 'First Second');
  assert.equal(read('<ul><li>a</li><li>b</li></ul>'), 'a b');
  assert.equal(read('<h2>Title</h2>\n\n   <p>  body   text </p>'), 'Title body text');
  assert.equal(read('a<hr>b'), 'a b');
});

test('an image is the image, read as its alt text', () => {
  assert.equal(read('A <img src="/paw.svg" alt="paw  print"> here'), 'A [img:paw print] here');
  assert.equal(read('<img src=x onerror="alert(1)">'), '[img:]');
  assert.equal(plain('A <img src="/a.png" alt="cat"> sat'), 'A cat sat');
});

test('components and unknown tags are chips with their names', () => {
  assert.equal(read('Hi <Greeting name="Ada" /> there'), 'Hi <Greeting> there');
  assert.equal(read('<Card>inside</Card>'), '<Card>inside');
  assert.equal(read('<my-widget>w</my-widget> <video src="a.mp4"></video>'), '<my-widget>w <video>');
  assert.equal(read('<Icon.Star />'), '<Icon.Star>');
  assert.equal(plain('Hi <Greeting /> there'), 'Hi there');
});

test('links are styled only for addresses a reader could follow', () => {
  assert.equal(read('<a href="https://example.com">site</a>'), 'link(site)');
  assert.equal(read('<a href="/about">about</a> <a href="#top">top</a> <a href="mailto:a@b.c">mail</a>'), 'link(about) link(top) link(mail)');
  for (const bad of ['javascript:alert(1)', 'JavaScript:alert(1)', ' java\tscript:alert(1)', '&#106;avascript:alert(1)', 'data:text/html,x', 'vbscript:x']) {
    assert.equal(read(`<a href="${bad}">click</a>`), 'click', bad);
  }
  assert.equal(read('<a>no address</a>'), 'no address');
});

test('scripts, styles and frames vanish with everything inside them', () => {
  assert.equal(read('a<script>alert("x")</script>b'), 'ab');
  assert.equal(read('a<style>p{color:red}</style>b'), 'ab');
  assert.equal(read('a<iframe src="https://evil"><p>x</p></iframe>b'), 'ab');
  assert.equal(read('a<SCRIPT type="module">x</ScRiPt>b'), 'ab');
  assert.equal(read('a<script>never closed'), 'a');
  assert.equal(read('a<svg><text>s</text></svg>b'), 'ab');
});

test('no attribute survives into the tree', () => {
  const { nodes } = richPreviewOf('<em onclick="x()" style="x" class="y">a</em><span onmouseover="z">b</span>');
  assert.deepEqual(JSON.parse(JSON.stringify(nodes)), [
    { kind: 'mark', mark: 'italic', children: [{ kind: 'text', text: 'a' }] },
    { kind: 'text', text: 'b' },
  ]);
});

test('broken markup still reads: unclosed, stray, crossed and cut-off tags', () => {
  assert.equal(read('<em>never closed'), 'italic(never closed)');
  assert.equal(read('stray</em> close'), 'stray close');
  assert.equal(read('<b><i>crossed</b> after</i>'), 'bold(italic(crossed)) after');
  assert.equal(read('every <em>prop'), 'every italic(prop)');
  assert.equal(read('cut off <em cla'), 'cut off');
  assert.equal(read('cut off </em'), 'cut off');
  assert.equal(read('a < b and c > d'), 'a < b and c > d');
  assert.equal(read('<!-- note -->kept<!-- open'), 'kept');
  assert.equal(read('<!doctype html>doc'), 'doc');
  assert.equal(read('<em></em>empty'), 'empty');
  assert.equal(read('<img alt="unterminated'), '');
  assert.equal(read('<Card title={a ? "x" : "y"}>braces</Card>'), '<Card>braces');
});

test('entities are decoded, including numbers, and broken ones read as written', () => {
  assert.equal(read('Tom &amp; Jerry &mdash; &lt;b&gt; &#39;q&#39; &#x1F600;'), "Tom & Jerry — <b> 'q' 😀");
  assert.equal(decodeEntities('&nope; &#0; &#xD800; &#x110000; &amp'), '&nope; � � � &amp');
  assert.equal(read('&lt;script&gt;alert(1)&lt;/script&gt;'), '<script>alert(1)</script>');
});

test('whether a value holds markup', () => {
  assert.equal(hasRichMarkup('every pet gets a <em>proper</em> hello'), true);
  assert.equal(hasRichMarkup('Tom &amp; Jerry'), true);
  assert.equal(hasRichMarkup('<br>'), true);
  assert.equal(hasRichMarkup('plain words'), false);
  assert.equal(hasRichMarkup('a < b & c > d'), false);
  assert.equal(hasRichMarkup(''), false);
});

test('huge input is clipped to its bound and says so', () => {
  const huge = '<em>x</em> '.repeat(50_000);
  const model = richPreviewOf(huge);
  assert.equal(model.clipped, true);
  assert.ok(model.nodes.length <= RICH_PREVIEW_LIMITS.nodesMax + 2 * RICH_PREVIEW_LIMITS.depthMax + 1);
  assert.ok(model.plain.length <= RICH_PREVIEW_LIMITS.plainCharsMax + 1);
  assert.equal(richPreviewOf('a'.repeat(RICH_PREVIEW_LIMITS.inputCharsMax + 1)).clipped, true);
  assert.equal(richPreviewOf('<em>short</em>').clipped, false);
  assert.equal(richPreviewOf('<em>short</em> tail words').clipped, false);
});

test('deep nesting flattens past the depth bound instead of growing the tree', () => {
  const deep = '<span><em>'.repeat(200) + 'core' + '</em></span>'.repeat(200);
  const model = richPreviewOf(deep);
  assert.equal(model.clipped, true);
  assert.equal(model.plain, 'core');
  let depth = 0;
  let nodes = model.nodes;
  while (nodes.length > 0 && nodes[0].kind === 'mark') {
    depth += 1;
    nodes = nodes[0].children;
  }
  assert.ok(depth <= RICH_PREVIEW_LIMITS.depthMax, `depth ${depth}`);
});

test('the scanner moves forward on every shape and keeps its token bound', () => {
  const shapes = ['<', '</', '<!', '<?', '<a', '<a ', '<a =', '<a b=', '<a b="', "<a b='x", '<a b={', '<a b={{}', '</>', '<>', '&', '&#', '&#x;'];
  for (const shape of shapes) {
    previewTokens(shape);
    previewTokens(`${shape} tail`);
    richPreviewOf(shape);
  }
  const bounded = previewTokens('<b>'.repeat(10_000));
  assert.ok(bounded.tokens.length <= 4096);
  assert.equal(bounded.complete, false);
});
