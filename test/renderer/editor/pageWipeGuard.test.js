// Goal: the data loss of preview build 26 cannot happen again. Its home page (a `<Layout>` around
// every section, consts the markup reads, a dozen imports) was written down to its frontmatter
// fence and one import. Those bytes are exactly what the app's own delete makes of the page when
// the node deleted is the one root, `<Layout>`: the removal takes every section, and the cleanup
// that follows a delete (pageQueries.ts, prunedAfterRemoval) drops each import and declaration
// nothing reads any more, leaving the one import a dropped declaration used to read.
// Method: the real parser, the app's removal and prune, and the renderer's real sender against
// main's real handlers (page:editBatch, then page:edit one request at a time) in the windowless
// harness on a temporary project. First the fingerprint: the predicted page is the wiped file,
// byte for byte. Then the write: refused by main's page-wipe guard, the page untouched, and an
// ordinary delete on the same page still applies and undoes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const load = require('../../helpers/rendererModule');
const { parsePage, serializePage } = require('#dist/electron/parse/astroParser.js');
const { parsePageDiskRead, parsePageEditResult } = require('#dist/shared/ipc/pageSave.js');

const { prunedAfterRemoval } = load('src/app/model/pageQueries.ts');
const { removalGesture } = load('src/editor/insertGestures.ts');
const gestures = load('src/editor/editGestures.ts');
const edits = load('src/editor/pageEdits.ts');

// The home page's shape, its words replaced.
const HOME = [
  '---',
  'import Layout from "@/layouts/BaseLayout.astro";',
  'import Section from "@/components/wrapper/Section.astro";',
  'import FaqSection from "@/components/section/FaqSection.astro";',
  'import HomeSpecies from "@/components/content/HomeSpecies.astro";',
  'import HeroHome from "@/components/content/HeroHome.astro";',
  'import ServicesExplorer from "@/components/content/ServicesExplorer.astro";',
  'import { getServices } from "@/utils/content.ts";',
  'import inline1 from "@/assets/images/home/inline-1.webp";',
  '',
  'const services = await getServices();',
  '',
  'const species = ["Dogs", "Cats", "Rabbits"];',
  '',
  'const faqs = [',
  '  { question: "One?", answer: "Yes." },',
  '  { question: "Two?", answer: "No." },',
  '];',
  '---',
  '',
  '<Layout description="Home">',
  '  <HeroHome />',
  '',
  '  <HomeSpecies names={species} image={inline1} />',
  '',
  '  <Section id="services">',
  '    <ServicesExplorer services={services} heading="Services" />',
  '  </Section>',
  '',
  '  <FaqSection faqs={faqs} heading="Questions" />',
  '</Layout>',
  '',
].join('\n');
const WIPED = '---\nimport { getServices } from "@/utils/content.ts";\n\n\n\n\n---\n';

// The app's delete of `nodeId` (appNodeEdits.ts, removeNode): the removal, then the prune, one step.
function deleteGesture(model, nodeId) {
  const removal = removalGesture([nodeId], { urgency: true });
  const afterRemoval = removal.apply(model);
  const prune = (next) => prunedAfterRemoval(next).model;
  const pruning = gestures.frontmatterGesture(afterRemoval, { coalesceKey: undefined, urgency: true }, prune);
  return gestures.sequence(removal, pruning);
}

test('deleting the page’s one root and pruning what it read predicts exactly the wiped file', () => {
  const model = parsePage(HOME, { locs: true }).model;
  const roots = model.nodes.filter((node) => node.kind === 'component' || node.kind === 'element');
  assert.equal(roots.length, 1, 'one root holds the whole page');
  const predicted = deleteGesture(model, roots[0].id).apply(model);
  assert.equal(predicted.nodes.length, 0);
  assert.equal(serializePage(predicted), WIPED, 'the bytes preview 26 left on disk');
});

test('main refuses that write: the page stays byte for byte; an ordinary delete still applies and undoes', async (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-page-wipe-'));
  fs.mkdirSync(path.join(root, 'src/pages'), { recursive: true });
  fs.mkdirSync(path.join(root, 'user'));
  fs.writeFileSync(path.join(root, 'package.json'), '{"dependencies":{"astro":"*"}}');
  const { mainHarness } = await import('../../helpers/mainHarness.ts');
  const harness = mainHarness(path.join(root, 'user'));
  context.after(() => {
    harness.dispose();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const file = path.join(root, 'src/pages/index.astro');
  fs.writeFileSync(file, HOME);
  const read = parsePageDiskRead(await harness.invoke('page:read', file));
  assert.ok(read.editable);
  const origin = { checksum: read.checksum, source: read.source, model: read.model };
  const send = async (request) => parsePageEditResult(await harness.invoke('page:edit', request));
  const sendBatch = async (request) => parsePageEditResult(await harness.invoke('page:editBatch', request));
  const layout = read.model.nodes.find((node) => node.kind === 'component');
  assert.ok(layout !== undefined);
  const wipe = await edits.sendGesture({ path: file, origin, gesture: deleteGesture(read.model, layout.id), record: record(), send, sendBatch });
  assert.equal(wipe.tag, 'refused');
  assert.equal(wipe.reason, 'would-break-page');
  assert.equal(fs.readFileSync(file, 'utf8'), HOME, 'the page is untouched');
  // A section deleted on the same page is an ordinary edit: it applies, and its undo restores it.
  const section = layout.children.find((node) => node.kind === 'component' && node.name === 'Section');
  assert.ok(section !== undefined);
  const step = record();
  const applied = await edits.sendGesture({ path: file, origin, gesture: deleteGesture(read.model, section.id), record: step, send, sendBatch });
  assert.equal(applied.tag, 'applied');
  assert.ok(!fs.readFileSync(file, 'utf8').includes('ServicesExplorer'));
  assert.equal(step.outcome.tag, 'applied');
  assert.ok(step.outcome.applied.length > 0, 'the step holds its inverse');
  for (const write of [...step.outcome.applied].reverse()) {
    const undone = await send({ pagePath: file, authoredChecksum: write.checksum, edit: { tag: 'revert', hunks: write.inverse } });
    assert.ok(undone.ok);
  }
  assert.equal(fs.readFileSync(file, 'utf8'), HOME, 'undone byte for byte');
});

// An undo step waiting on its gesture's one write, as the edit queue opens it.
function record() {
  return { outcome: { tag: 'pending', waiting: 1, applied: [] } };
}
