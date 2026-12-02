// Goal: a component's `set:html` props are classed by where their HTML lands, so the Settings panel edits a heading's
// HTML as one run of marked words and keeps the full rich text editor everywhere else. Inline when the host or any
// element around it takes phrasing content only (h1–h6, p, span, button, label …); block for flow containers (div,
// section, li, td …), transparent elements alone, components and anything the scan cannot tell; a prop used in several
// places is inline when any place is.
// Method: the classification table runs over the pure rule (hostContentModel) with positive and negative cases, then
// whole component sources go through inlineHtmlPropsOf, the parse the Desktop and Studio scans run: direct hosts,
// fragments inside a host, nested hosts, several uses, renamed props, dynamic tags, printed text, an unreadable
// template, and the bounds.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combinedContentModel, hostContentModel, HOST_ANCESTRY_MAX, PHRASING_HOSTS } from '#dist/shared/page/htmlContentModel.js';
import { inlineHtmlPropsOf } from '#dist/electron/parse/htmlPropHosts.js';

const component = (destructure: string, template: string): string => `---\nconst { ${destructure} } = Astro.props;\n---\n${template}\n`;

test('the classification table: phrasing-only hosts are inline, flow and unknown hosts are block', () => {
  for (const tag of [
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'p',
    'span',
    'button',
    'label',
    'legend',
    'summary',
    'strong',
    'em',
    'small',
    'code',
    'q',
    'cite',
    'time',
    'abbr',
    'mark',
    'option',
  ]) {
    assert.equal(hostContentModel([tag]), 'inline', tag);
  }
  // Flow content per the HTML standard (dt and figcaption included), transparent elements, components, unknown tags.
  for (const tag of [
    'div',
    'section',
    'article',
    'aside',
    'main',
    'li',
    'td',
    'th',
    'blockquote',
    'details',
    'figure',
    'figcaption',
    'form',
    'dt',
    'dd',
    'body',
    'template',
    'a',
    'ins',
    'del',
    'slot',
    'Heading',
    'my-element',
  ]) {
    assert.equal(hostContentModel([tag]), 'block', tag);
  }
  assert.equal(hostContentModel([]), 'block', 'no host at all (a fragment at the top) keeps the full editor');
});

test('nested hosts: an inline-only element anywhere around the host wins', () => {
  assert.equal(hostContentModel(['a', 'h1']), 'inline', 'a link inside a heading');
  assert.equal(hostContentModel(['div', 'button']), 'inline', 'even invalid flow inside a button is held to the button');
  assert.equal(hostContentModel(['a', 'div', 'section']), 'block', 'a link in flow content takes flow content');
  assert.equal(hostContentModel(['Card', 'li']), 'block', 'a component in a list item decides nothing');
  assert.equal(hostContentModel(['H1']), 'block', 'a component named H1 is not an <h1>');
});

test('several uses: inline when any is, block when none is', () => {
  assert.equal(combinedContentModel(['block', 'inline']), 'inline');
  assert.equal(combinedContentModel(['block', 'block']), 'block');
  assert.equal(combinedContentModel([]), 'block');
});

test('bounds: the ancestry the rule reads is capped and asserted', () => {
  assert.equal(PHRASING_HOSTS.has('div'), false);
  assert.throws(() => hostContentModel(Array.from({ length: HOST_ANCESTRY_MAX + 1 }, () => 'div')), /ancestry is bounded/);
  assert.throws(() => hostContentModel(['']), /tag name/);
});

test('the owner case: an h1 that sets its HTML from a prop is inline; a div body is block', () => {
  const source = component(
    'title, body',
    '<section class="hero-page">\n  <h1 class="hero-page_title text-style-display" set:html={title} />\n  <div class="hero-page_body" set:html={body} />\n</section>',
  );
  assert.deepEqual(inlineHtmlPropsOf(source), ['title']);
});

test('fragments: the element around a fragment is the host', () => {
  assert.deepEqual(inlineHtmlPropsOf(component('heading', '<h2 class="x"><Fragment set:html={heading} /></h2>')), ['heading']);
  assert.deepEqual(inlineHtmlPropsOf(component('heading', '<div><Fragment set:html={heading} /></div>')), []);
  assert.deepEqual(inlineHtmlPropsOf(component('heading', '<Fragment set:html={heading} />')), [], 'a fragment at the top has no host');
  assert.deepEqual(inlineHtmlPropsOf(component('label', '<a href="/"><Fragment set:html={label} /></a>')), [], 'a link alone is transparent');
  assert.deepEqual(inlineHtmlPropsOf(component('label', '<p><a href="/" set:html={label} /></p>')), ['label'], 'a link in a paragraph');
});

test('several uses of one prop: the most restrictive wins', () => {
  const source = component('text', '<div set:html={text} />\n<button type="button" set:html={text} />');
  assert.deepEqual(inlineHtmlPropsOf(source), ['text']);
});

test('renamed props, defaults and attributes holding `>` are read through the parse', () => {
  assert.deepEqual(inlineHtmlPropsOf(component('heading: shown = "Hi"', '<h3 data-test={a > b ? "x" : "y"} set:html={shown} />')), ['heading']);
  assert.deepEqual(inlineHtmlPropsOf(component('caption', '<figcaption set:html={caption} />')), [], 'figcaption takes flow content');
});

test('what is not followed keeps the full editor', () => {
  const dynamic = `---\nconst { tag: Tag = "h2", title } = Astro.props;\n---\n<Tag set:html={title} />\n`;
  assert.deepEqual(inlineHtmlPropsOf(dynamic), [], 'a dynamic tag an instance may change');
  assert.deepEqual(inlineHtmlPropsOf(component('title', '<h1>{title}</h1>')), [], 'printed text is escaped, never HTML');
  assert.deepEqual(inlineHtmlPropsOf(component('title', '<h1 set:html={title.trim()} />')), [], 'an expression is not one prop');
  assert.deepEqual(inlineHtmlPropsOf(component('title', '<h1 set:html={other} />')), [], 'a name that is not a prop');
  assert.deepEqual(inlineHtmlPropsOf('---\nconst { title } = Astro.props;\n---\n<h1 set:html={title}>\n<div>\n'), [], 'an unreadable template');
  assert.deepEqual(inlineHtmlPropsOf('<h1>static</h1>'), [], 'no props at all');
});

test('bounds: at most as many as the props set as HTML', () => {
  const names = Array.from({ length: 12 }, (_, index) => `p${String(index)}`);
  const source = component(names.join(', '), names.map((name) => `<h2 set:html={${name}} />`).join('\n'));
  const inline = inlineHtmlPropsOf(source);
  assert.equal(inline.length, 8);
  assert.deepEqual(inline, names.slice(0, 8));
});
