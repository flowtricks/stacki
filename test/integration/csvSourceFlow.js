// Goal: see a spreadsheet file become a CMS source in the real app, end to end, and keep screenshots for a person:
// the Add source menu, the CSV step with its preview, Review changes as highlighted code, the done step, the table of
// the new source with a formula cell's mark, a column's menu with the file's column changes, a cell edited and the
// edit undone with the app's own undo; files are read from disk after each step.
//
// Method: a generated fixture project in a temporary directory (the studio fixture site, its installed packages
// cloned beside it copy-on-write, plus src/data/staff.csv), never the owner's projects. The built app
// (`npm run build:runtime`, `npx vite build`) is launched by Playwright's Electron driver with a mock keychain, its own
// user data directory, a hidden window and stand-in `claude` and `codex` commands first on PATH, and driven with real
// clicks and keys. Outside the gate: `node test/integration/csvSourceFlow.js <screenshot directory>`.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const flow = require('./cmsTableFlow.js');

const STAFF_CSV = 'slug,name,role,bio\nanna,Anna Berg,Design,Draws the plans\nben,Ben Ode,Build,=SUM(A1)\nzara,Zara Ali,Lead,"Says ""hi"""\n';

async function shot(window, name) {
  fs.mkdirSync(flow.SHOTS, { recursive: true });
  const file = path.join(flow.SHOTS, `${name}.png`);
  await window.screenshot({ path: file });
  console.log(`screenshot ${file}`);
}

const read = (project, file) => (fs.existsSync(path.join(project, file)) ? fs.readFileSync(path.join(project, file), 'utf8') : undefined);

async function run() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-csv-source-flow-')));
  const project = path.join(root, 'site');
  flow.writeFixture(project);
  fs.writeFileSync(path.join(project, 'src/data/staff.csv'), STAFF_CSV);
  const config = read(project, 'src/content.config.ts');
  const { app, window } = await flow.launch(root, project);
  try {
    await window.click('button[aria-label^="CMS ("]');
    await window.getByText('Content Collections', { exact: true }).first().click();
    // The Add source menu: a plain collection, then the CSV source with its icon and line.
    await window.locator('button[title="Add source"]').click();
    await window.getByRole('menuitem', { name: /Spreadsheet file \(CSV\)/ }).waitFor({ timeout: flow.WAIT_MS });
    await shot(window, '1-add-source-menu');
    await window.getByRole('menuitem', { name: /Spreadsheet file \(CSV\)/ }).click();
    // The CSV step: pick the file, read its rows.
    await window.locator('.add-source-dialog .dd-trigger').first().click();
    await window.locator('.dd-option', { hasText: 'staff.csv' }).first().click();
    await window.locator('.csv-preview table').waitFor({ timeout: flow.WAIT_MS });
    await shot(window, '2-csv-step-preview');
    await window.getByRole('button', { name: 'Review changes' }).click();
    await window.locator('.add-source-file').first().waitFor({ timeout: flow.WAIT_MS });
    assert.equal(read(project, 'src/loaders/table-file.ts'), undefined, 'nothing is written before Add');
    await shot(window, '3-review-changes');
    await window.locator('.add-source-dialog .modal-footer button.primary').click();
    await window.locator('.add-source-done').waitFor({ timeout: flow.WAIT_MS });
    await shot(window, '4-done');
    assert.match(read(project, 'src/loaders/table-file.ts') ?? '', /^\/\/ stacki:source csv-file v1/);
    assert.match(read(project, 'src/content.config.ts') ?? '', /tableFile\('src\/data\/staff\.csv'/);
    await window.getByRole('button', { name: 'Open table' }).click();
    // The new source's table (the table view, whichever the person last used).
    await window.locator('.cms-items-view-toggle, .cms-table-view').first().waitFor({ timeout: flow.WAIT_MS });
    if ((await window.locator('.cms-table-view').count()) === 0) {
      await window.locator('.cms-items-view-toggle [aria-label="Table"]').click();
    }
    await window.locator('.cms-table-scroller').waitFor({ timeout: flow.WAIT_MS });
    await window.locator('.cms-table-formula').first().waitFor({ timeout: flow.WAIT_MS });
    await shot(window, '5-csv-table');
    // A column's menu offers the file's column changes.
    await window
      .locator('.cms-table-head [role="columnheader"]', { hasText: 'Role' })
      .first()
      .click({ button: 'right' })
      .catch(() => undefined);
    const menuButton = window.locator('.cms-table-head [role="columnheader"]', { hasText: 'Role' }).locator('button').last();
    if ((await window.getByRole('menuitem', { name: 'Rename column' }).count()) === 0) {
      await menuButton.click();
    }
    await window.getByRole('menuitem', { name: 'Rename column' }).waitFor({ timeout: flow.WAIT_MS });
    await shot(window, '6-column-menu');
    await window.keyboard.press('Escape');
    // A cell edited in place, then undone with the app's undo: the file goes back byte for byte.
    const before = read(project, 'src/data/staff.csv');
    const roleCell = window.locator('.cms-table-row:not(.cms-table-head):not(.cms-table-group) >> nth=0').locator('[data-column="role"]');
    await roleCell.dblclick();
    await window.keyboard.press(`${flow.MOD}+A`);
    await window.keyboard.type('Design lead');
    await window.keyboard.press('Enter');
    await flow.waitFor({ what: 'the cell is written', read: () => read(project, 'src/data/staff.csv'), until: (text) => text !== before });
    assert.equal(read(project, 'src/data/staff.csv'), before.replace('anna,Anna Berg,Design,', 'anna,Anna Berg,Design lead,'), 'one cell, one line');
    await shot(window, '7-cell-edited');
    await window.keyboard.press('Escape');
    await window.keyboard.press(`${flow.MOD}+Z`);
    await flow.waitFor({ what: 'the edit is undone', read: () => read(project, 'src/data/staff.csv'), until: (text) => text === before });
    assert.equal(read(project, 'src/content.config.ts') === config, false, 'the source stays added');
    console.log('csv source flow: passed');
  } finally {
    await app.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
}

if (require.main === module) {
  run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = { run };
