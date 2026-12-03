// Goal: in Studio, the Frontmatter manager's Switch component… opens the Components panel to choose, and Switch asset…
// on an image opens the Assets panel, the same way Desktop does, because both run the shared modules rather than a copy.
// Methodology: read Studio's editor view and assert it follows component picks through the vendored
// `followComponentPicks` with its own `components` panel, and that the shared files are in the inventory. Then drive the
// vendored follower with Studio's panel names: a pick and a Cancel go back to the panel that was open (none included),
// leaving for another panel stays there, and an invalid request is refused. The rendered menu, the row click and the
// writes are covered against the same files by the Desktop suite `test/renderer/props/frontmatterRowMenu.test.js`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { answerComponentRequest, endComponentRequest, followComponentPicks, requestComponent } from '../vendor/stacki/src/ui/componentPick';
import { assetSwitchPresentation } from '../vendor/stacki/src/features/props/frontmatter/assetSwitch';
import type { Panel } from '../src/app/EditorRail';

const read = (file: string) => readFile(new URL(`../${file}`, import.meta.url), 'utf8');

test('Studio’s editor view opens its Components panel for a component pick, through the shared follower', async () => {
  const view = await read('src/app/useEditorView.ts');
  const inventory = await read('scripts/shared-source.json');
  assert.ok(view.includes("import { followComponentPicks } from '../../vendor/stacki/src/ui/componentPick';"));
  assert.ok(view.includes("followComponentPicks<Panel | undefined>('components', setPanel)"));
  for (const file of ['src/ui/componentPick.ts', 'src/features/palette/ComponentPickBanner.tsx', 'src/features/props/frontmatter/assetSwitch.ts']) {
    assert.ok(inventory.includes(`"${file}"`), `Studio vendors ${file}`);
  }
  // An image switch asks for the panel, which Studio's asset listener answers by opening its Assets panel.
  assert.equal(assetSwitchPresentation('image', 'menu'), 'panel');
  assert.equal(assetSwitchPresentation('video', 'menu'), 'overlay');
  assert.ok(view.includes("overlay.current = request.presentation === 'overlay'"), 'A panel pick opens the Assets panel');
});

test('the follower with Studio’s panels: back after a pick or Cancel, put after leaving', () => {
  for (const start of ['navigator', 'properties', undefined] as const) {
    let panel: Panel | undefined = start;
    const stop = followComponentPicks<Panel | undefined>('components', (update) => {
      panel = update(panel);
    });
    const request = { name: 'Card', current: 'src/components/Card.astro', onPick: () => undefined };
    requestComponent(request);
    assert.equal(panel, 'components');
    answerComponentRequest('src/components/Tile.astro');
    assert.equal(panel, start);
    requestComponent(request);
    endComponentRequest('cancelled');
    assert.equal(panel, start);
    requestComponent(request);
    panel = 'assets';
    endComponentRequest('left');
    assert.equal(panel, 'assets');
    stop();
  }
  assert.throws(() => requestComponent({ name: 'Card', current: '', onPick: () => undefined }), /names the component in use/);
});
