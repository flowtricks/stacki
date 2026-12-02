// Goal: a role that may type words on the canvas may write the frontmatter strings a loop's components print, and no others.
// The server learns which strings those are from `printedLiterals` (the same tracing the canvas offers its targets from), so a
// loop's prop (`heading={feature.title}`) must list each item's literal, or the canvas would offer a write the server refuses.
// Method: run the real tracing over a page with a looped Card and check the ranges it returns: each item's string of a literal
// array is a printed range; an item the page never prints, a literal that is not a string, a joined string and a list that is not a
// literal are not.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { printedLiterals } from '../src/features/roles/editorFacts';

const FILE = 'src/pages/index.astro';
const textProp = (component: string, prop: string) => (component === 'Card' && prop === 'heading' ? ('text' as const) : undefined);
const page = (frontmatter: string, body: string) => `---\nimport Card from '../components/Card.astro';\n${frontmatter}\n---\n${body}\n`;
const words = (source: string, ranges: readonly { readonly start: number; readonly end: number }[]) =>
  ranges.map((range) => source.slice(range.start, range.end));

test('every item of a literal array a looped Card prints from its item is a printed literal', async () => {
  const source = page('const features = [{ title: \'Fast\' }, { title: "Safe" }];', '{features.map((feature) => <Card heading={feature.title} />)}');
  assert.deepEqual(words(source, await printedLiterals(FILE, source, textProp)).sort(), ['"Safe"', "'Fast'"]);
});

test('a prop of another name, an item that is not one plain string and a list that is not a literal print nothing', async () => {
  const other = page("const features = [{ title: 'Fast' }];", '{features.map((feature) => <Card label={feature.title} />)}');
  assert.deepEqual(await printedLiterals(FILE, other, textProp), []);
  const joined = page("const features = [{ title: 'a' + 'b' }, { title: 3 }];", '{features.map((feature) => <Card heading={feature.title} />)}');
  assert.deepEqual(await printedLiterals(FILE, joined, textProp), []);
  const fetched = page('const features = await fetchFeatures();', '{features.map((feature) => <Card heading={feature.title} />)}');
  assert.deepEqual(await printedLiterals(FILE, fetched, textProp), []);
  const unrelated = page("const features = [{ title: 'Fast' }, { note: 'Not printed' }];", '{features.map((feature) => <Card heading={feature.title} />)}');
  assert.deepEqual(words(unrelated, await printedLiterals(FILE, unrelated, textProp)), ["'Fast'"]);
});

test('a prop bound outside a loop is still followed as before', async () => {
  const source = page("const title = 'Alone';", '<Card heading={title} />');
  assert.deepEqual(words(source, await printedLiterals(FILE, source, textProp)), ["'Alone'"]);
});
