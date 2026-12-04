// Goal: project recipes resolve identically in both hosts without ambiguous references, and a recipe of any size
// resolves (AGENTS.md rule 11): no node, child, level or file-size cap.
// Method: exercise parsing, explicit emptiness, nested overrides and hostile paths; then large recipes well past the old
// caps (256 nodes, 32 children, 12 levels, 256 KiB), a diamond that would expand exponentially without memoisation,
// and cycles, which are reported by name. Timings are generous bounds that only catch exponential or quadratic work.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseComponentDefaults,
  parseDefaultsSource,
  resolveComponentRecipe,
  relinkDefaults,
  resolveComponentRecipeTree,
  defaultsIssues,
  type RecipeChild,
} from '#dist/shared/properties/componentDefaults.js';
import { parseIpcPayload } from '#dist/shared/ipc/ipcPayloads.js';
import { parseMetadataResult } from '#dist/shared/properties/projectMetadata.js';
import { measureSpeedFactor } from '../../helpers/scaleFixtures.ts';

const heading = 'src/components/Heading.astro';
const wrapper = 'src/components/Wrapper.astro';
const catalog = [
  { file: heading, name: 'Heading', props: ['level'], slots: ['default'], slotText: true },
  { file: wrapper, name: 'Wrapper', props: [], slots: ['default', 'aside'], slotText: false },
];
const config = parseComponentDefaults({
  version: 1,
  components: {
    [heading]: { props: { level: 2, hidden: false }, text: 'Literal <text> & {code}' },
    [wrapper]: { children: [{ component: heading }, { component: heading, text: '' }] },
  },
});

test('recipes preserve typed props and distinguish inherited, overridden and empty content', () => {
  const resolved = resolveComponentRecipe(wrapper, config, catalog);
  assert.equal(resolved.ok, true);
  if (!resolved.ok || resolved.value.content.kind !== 'children') {
    assert.fail('Expected wrapper children');
  }
  const first = resolved.value.content.children[0];
  const second = resolved.value.content.children[1];
  assert.ok(first && 'component' in first);
  assert.ok(second && 'component' in second);
  assert.deepEqual(first.content, {
    kind: 'text',
    text: 'Literal <text> & {code}',
  });
  assert.deepEqual(second.content, { kind: 'text', text: '' });
  assert.deepEqual(first.props, { level: 2, hidden: false });
  const empty = parseComponentDefaults({ version: 1, components: { [wrapper]: { children: [] } } });
  assert.deepEqual(resolveComponentRecipe(wrapper, empty, catalog), {
    ok: true,
    value: { component: wrapper, props: {}, content: { kind: 'children', children: [] } },
  });
});

test('malformed recipes and unsafe paths are rejected at the boundary', () => {
  for (const value of [
    undefined,
    {},
    { version: 2, components: {} },
    { version: 1, components: { '../Heading.astro': {} } },
    { version: 1, components: { '/src/Heading.astro': {} } },
    { version: 1, components: { 'src/../Heading.astro': {} } },
    { version: 1, components: { [heading]: { text: 12 } } },
    { version: 1, components: { [heading]: { text: '', children: [] } } },
    { version: 1, components: { [heading]: { props: { level: Infinity } } } },
    { version: 1, components: { [heading]: { props: { value: {} } } } },
  ]) {
    assert.throws(() => parseComponentDefaults(value));
  }
  assert.equal(parseDefaultsSource('{broken').ok, false);
  // Default text of any length is the user's own: 64 KiB (four times the old cap) parses whole.
  const long = 'x'.repeat(65_536);
  assert.equal(parseComponentDefaults({ version: 1, components: { [heading]: { text: long } } }).components[heading]?.text, long);
});

test('missing files, slots and cycles produce actionable failures', () => {
  assert.equal(resolveComponentRecipe(wrapper, config, catalog.slice(1)).ok, false);
  const cycle = parseComponentDefaults({
    version: 1,
    components: {
      [wrapper]: { children: [{ component: wrapper }] },
    },
  });
  assert.equal(resolveComponentRecipe(wrapper, cycle, catalog).ok, false);
  const noSlot = catalog.map((item) => ({ ...item, slots: [] }));
  assert.equal(resolveComponentRecipe(wrapper, config, noSlot).ok, false);
});

test('a recipe far past the old caps parses and resolves, and fast', () => {
  // 40 levels, 200 children on the deepest wrapper, over 2,000 nodes, and a file over 2 MB.
  let child: RecipeChild = {
    component: wrapper,
    children: Array.from({ length: 200 }, (_, index) => ({ component: heading, text: `Item ${index} ${'x'.repeat(10_000)}` })),
  };
  for (let depth = 0; depth < 40; depth += 1) {
    child = { component: wrapper, children: [child, ...Array.from({ length: 60 }, () => ({ element: 'p', text: 'Words' }))] };
  }
  const source = JSON.stringify({ version: 1, components: { [wrapper]: { children: [child] } } });
  assert.ok(source.length > 2_000_000, 'the file is past 2 MB');
  const started = performance.now();
  const parsed = parseDefaultsSource(source);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) {
    return;
  }
  const resolved = resolveComponentRecipeTree(wrapper, parsed.value, catalog);
  const elapsedMs = performance.now() - started;
  assert.equal(resolved.ok, true);
  if (resolved.ok) {
    assert.ok(resolved.value.nodes > 2_000, `the tree holds ${resolved.value.nodes} nodes`);
    assert.ok(resolved.value.depth > 40, 'every level is kept');
  }
  // The bound on the reference machine, scaled by how much slower this one runs a fixed workload (scaleFixtures.ts).
  const resolveMsBound = Math.round(5_000 * measureSpeedFactor());
  assert.ok(elapsedMs < resolveMsBound, `a large recipe resolved in ${elapsedMs.toFixed(0)} ms`);
});

test('a recipe that inserts the next twice, thirty levels down, resolves once per recipe', () => {
  // Expanded, this is 2^30 components: more elements than one file can hold. Each recipe resolves once, so the answer
  // comes at once, and it is a clear refusal of the expansion, never a hang.
  const levels = 30;
  const branching = Array.from({ length: levels }, (_, index) => ({
    file: `src/components/Branch${index}.astro`,
    name: `Branch${index}`,
    props: [],
    slots: ['default'],
    slotText: false,
  }));
  const recipes = parseComponentDefaults({
    version: 1,
    components: Object.fromEntries(
      branching.map((component, index) => [
        component.file,
        { children: index === levels - 1 ? [] : Array.from({ length: 2 }, () => ({ component: `src/components/Branch${index + 1}.astro` })) },
      ]),
    ),
  });
  const started = performance.now();
  const deep = resolveComponentRecipeTree('src/components/Branch0.astro', recipes, branching);
  assert.equal(deep.ok, false);
  if (!deep.ok) {
    assert.equal(deep.error.code, 'recipe-too-large');
  }
  // Twelve levels down it expands to 4,095 components: it resolves, counted exactly.
  const shallow = resolveComponentRecipeTree(`src/components/Branch${levels - 12}.astro`, recipes, branching);
  assert.equal(shallow.ok, true);
  if (shallow.ok) {
    assert.equal(shallow.value.nodes, 2 ** 12 - 1);
    assert.equal(shallow.value.depth, 12);
  }
  const elapsedMs = performance.now() - started;
  // The bound on the reference machine, scaled by how much slower this one runs a fixed workload (scaleFixtures.ts).
  const diamondMsBound = Math.round(2_000 * measureSpeedFactor());
  assert.ok(elapsedMs < diamondMsBound, `the diamond resolved in ${elapsedMs.toFixed(0)} ms`);
});

test('a cycle is reported with the components on it, not capped', () => {
  const card = 'src/components/Card.astro';
  const cycleCatalog = [...catalog, { file: card, name: 'Card', props: [], slots: ['default'], slotText: false }];
  const selfCycle = parseComponentDefaults({ version: 1, components: { [wrapper]: { children: [{ component: wrapper }] } } });
  const self = resolveComponentRecipe(wrapper, selfCycle, cycleCatalog);
  assert.equal(self.ok, false);
  if (!self.ok) {
    assert.equal(self.error.code, 'recipe-cycle');
    assert.match(self.error.message, /Wrapper\.astro → src\/components\/Wrapper\.astro/);
  }
  const twoCycle = parseComponentDefaults({
    version: 1,
    components: { [wrapper]: { children: [{ component: card }] }, [card]: { children: [{ component: wrapper }] } },
  });
  const two = resolveComponentRecipe(wrapper, twoCycle, cycleCatalog);
  assert.equal(two.ok, false);
  if (!two.ok) {
    assert.equal(two.error.code, 'recipe-cycle');
    assert.match(two.error.message, /Card\.astro/);
  }
  assert.equal(defaultsIssues(twoCycle, cycleCatalog).length, 2, 'check-project names the cycle for each owner on it');
});

test('relink updates the owner and nested references without overwriting another preset', () => {
  const next = 'src/components/Title.astro';
  const result = relinkDefaults(config, heading, next);
  assert.equal(result.ok, true);
  if (!result.ok) {
    assert.fail('Relink failed');
  }
  assert.equal(result.value.components[heading], undefined);
  assert.deepEqual(result.value.components[next], config.components[heading]);
  const child = result.value.components[wrapper]?.children?.[0];
  assert.ok(child && 'component' in child);
  assert.equal(child.component, next);
  assert.equal(relinkDefaults(config, heading, wrapper).ok, false);
});

test('metadata IPC validates both directions and restricts file selection', () => {
  assert.deepEqual(parseIpcPayload('project:metadata', { projectPath: '/site', kind: 'guide' }), {
    projectPath: '/site',
    kind: 'guide',
  });
  assert.throws(() => parseIpcPayload('project:metadata', { projectPath: '/site', kind: '../secret' }));
  assert.deepEqual(parseMetadataResult({ ok: true, value: {} }), { ok: true, value: {} });
  assert.throws(() => parseMetadataResult({ ok: true, value: { source: 4 } }));
  assert.throws(() => parseMetadataResult({ ok: false, error: { code: 'disk' } }));
});
