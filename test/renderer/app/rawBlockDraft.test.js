// Goal: a closing tag typed inside a `<style>` or `<script>` window never takes the editor away from the person.
// The window keeps showing exactly what was typed so it can be deleted, nothing unsaveable is sent to the file, one
// notice is raised, and saving resumes once the closing tag is gone.
//
// Methodology: the window's draft hook (src/features/code/rawBlockDraft.ts), mounted with React in jsdom with
// recording stand-ins for the save and the notice. What counts as closing the block is checked against the real
// parser, so the hook cannot let through text the file would read back differently.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { parsePage } = require('#dist/electron/parse/astroParser.js');
const { repoPath } = require('../../helpers/sources.js');

const directory = repoPath('node_modules/.stacki-test/raw-block-draft');
fs.mkdirSync(directory, { recursive: true });
const bundle = path.join(directory, 'rawBlockDraft.js');
esbuild.buildSync({
  entryPoints: [repoPath('src/features/code/rawBlockDraft.ts')],
  outfile: bundle,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['react'],
  logLevel: 'silent',
});

const dom = new JSDOM('<div id="root"></div>');
global.window = dom.window;
global.document = dom.window.document;
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react');
const { createRoot } = require('react-dom/client');
const { closesRawBlock, useRawBlockDraft } = require(bundle);

for (const tag of ['style', 'script']) {
  test(`text that would end a <${tag}> block is exactly what the hook holds back`, () => {
    for (const inner of ['a', `<${tag}>`, `</${tag}>`, `<${tag}></${tag}>`, `a\n</${tag}`, '</', `</${tag.slice(0, 3)}`]) {
      const parsed = parsePage(`<${tag}>${inner}</${tag}>\n`, { locs: false });
      const keptWhole = parsed.editable && parsed.model.nodes[0].inner === inner;
      assert.equal(closesRawBlock(tag, inner), !keptWhole, JSON.stringify(inner));
    }
  });

  test(`a </${tag}> typed inside the window stays on screen, unsaved, until it is deleted`, async () => {
    const saved = [];
    const told = [];
    let draft;
    function Probe() {
      draft = useRawBlockDraft(
        { tag, key: 'page:n1', saved: saved.at(-1) ?? 'a' },
        (text) => saved.push(text),
        (name) => told.push(name),
      );
      return undefined;
    }
    const root = createRoot(document.getElementById('root'));
    await React.act(async () => root.render(React.createElement(Probe)));
    const type = (text) => React.act(async () => draft.change(text));

    await type(`a</${tag}>`);
    await type(`a</${tag}>b`);
    assert.equal(draft.value, `a</${tag}>b`, 'the window shows what was typed');
    assert.deepEqual(saved, [], 'nothing unsaveable reaches the file');
    assert.deepEqual(told, [tag], 'told once, not per keystroke');

    await type('ab');
    assert.equal(draft.value, 'ab');
    assert.deepEqual(saved, ['ab'], 'saving resumes');
    await React.act(async () => root.unmount());
  });
}
