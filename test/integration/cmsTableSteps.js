// The steps of the CMS table flow (cmsTableFlow.js says what it proves and how). Each step drives the real app and
// checks what the screen shows and what the project's files hold.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const flow = require('./cmsTableFlow.js');

const shot = async (window, name) => {
  const file = path.join(flow.SHOTS, `${name}.png`);
  await window.screenshot({ path: file });
  console.log(`screenshot ${file}`);
};
const readJson = (project, file) => JSON.parse(fs.readFileSync(path.join(project, file), 'utf8'));
const until = (what, read, check) => flow.waitFor({ what, read, until: check, timeoutMs: flow.WAIT_MS });

async function openCollection(window, name) {
  const label = name[0].toUpperCase() + name.slice(1);
  const row = window.getByText(label, { exact: true }).first();
  if ((await row.count()) === 0) {
    await window.click('button[aria-label^="CMS ("]');
    await window.getByText('data', { exact: true }).first().click();
  }
  await row.click();
  await window.locator('.cms-items-view-toggle, .cms-table-view').first().waitFor({ timeout: flow.WAIT_MS });
  if ((await window.locator('.cms-table-view').count()) === 0) {
    await window.locator('.cms-items-view-toggle [aria-label="Table"]').click();
  }
  await window.locator('.cms-table-scroller').waitFor({ timeout: flow.WAIT_MS });
  await window.waitForTimeout(300);
}

const headerNames = (window) => window.$$eval('.cms-table-head [role="columnheader"]', (cells) => cells.map((cell) => cell.textContent.trim()).slice(1));
const cell = (window, row, key) => window.locator(`.cms-table-row:not(.cms-table-head):not(.cms-table-group) >> nth=${row}`).locator(`[data-column="${key}"]`);
const popupDialogsOpen = (window) => window.$$eval('dialog[open]', (dialogs) => dialogs.length);

async function run() {
  fs.mkdirSync(flow.SHOTS, { recursive: true });
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-cms-table-')));
  const project = path.join(root, 'site');
  flow.writeFixture(project);
  let { app, window } = await flow.launch(root, project);
  const results = {};
  try {
    await openCollection(window, 'products');
    results.headers = await headerNames(window);
    assert.deepEqual(results.headers.slice(0, 3), ['Title', 'Price', 'Live']);
    await shot(window, '01-grid-with-toolbar');
    await inlineEdits(window, project);
    await openCollection(window, 'faqs');
    await longText(window, project);
    await openCollection(window, 'products');
    await anchoredEditors(window, project);
    await viewControls(window, project);
    await headerDrag(window);
    await savedViews(window, project);
    await pinning(window);
    await namedViews(window, project);
    await app.close();
    // A field the schema no longer has, named by the saved view: the view draws without it and says so once.
    const file = readJson(project, '.stacki/cms-views.json');
    const products = file.collections['local:data/products.json'].views[0];
    products.hidden.push('ghost');
    products.sorts.unshift({ field: 'ghost', direction: 'ascending' });
    fs.writeFileSync(path.join(project, '.stacki/cms-views.json'), `${JSON.stringify(file, undefined, 2)}\n`);
    ({ app, window } = await flow.launch(root, project));
    await restored(window);
    await bigCollection(window, results);
    await phone(window);
    console.log(JSON.stringify(results));
  } finally {
    await app.close();
  }
  return { root, project, results };
}

// Text, numbers and switches edit in the cell; Delete clears; undo puts it back.
async function inlineEdits(window, project) {
  await cell(window, 0, 'slug').click();
  await window.keyboard.type('new-linen');
  await window.keyboard.press('Enter');
  await until(
    'the typed slug saved',
    () => readJson(project, 'src/data/products.json')[0].slug,
    (slug) => slug === 'new-linen',
  );
  await cell(window, 1, 'price').click();
  await window.keyboard.press('Enter');
  await window.keyboard.press(`${flow.MOD}+A`);
  await window.keyboard.type('199');
  await window.keyboard.press('Tab');
  await until(
    'the price saved as a number',
    () => readJson(project, 'src/data/products.json')[1].price,
    (price) => price === 199,
  );
  // A switch flips on a click, as Airtable's checkbox does.
  await cell(window, 1, 'live').locator('.cms-table-switch').click();
  await until(
    'the switch saved',
    () => readJson(project, 'src/data/products.json')[1].live,
    (live) => live === true,
  );
  // Arrow keys move; Delete clears the chosen cell; undo restores it.
  await cell(window, 2, 'link').click();
  await window.keyboard.press('ArrowUp');
  await window.keyboard.press('Delete');
  await until(
    'Delete cleared the link',
    () => readJson(project, 'src/data/products.json')[1].link,
    (link) => link === '',
  );
  await window.keyboard.press(`${flow.MOD}+Z`);
  await until(
    'undo put the link back',
    () => readJson(project, 'src/data/products.json')[1].link,
    (link) => link === 'https://example.com/coat',
  );
  // Escape on a typed edit puts the value back.
  await cell(window, 0, 'price').click();
  await window.keyboard.type('7');
  await window.keyboard.press('Escape');
  assert.equal(readJson(project, 'src/data/products.json')[0].price, 49, 'Escape keeps the value');
  console.log('inline edits: ok');
}

// Long text grows a box over the cell, in place: no dialog, no backdrop; Escape restores, Enter saves.
async function longText(window, project) {
  const target = cell(window, 0, 'answer');
  await target.click();
  await window.keyboard.press('Enter');
  const box = window.locator('.cms-grid-longtext textarea');
  await box.waitFor({ timeout: flow.WAIT_MS });
  assert.equal(await popupDialogsOpen(window), 0, 'no modal dialog opens');
  const cellBox = await target.boundingBox();
  const panelBox = await window.locator('.cms-grid-longtext').boundingBox();
  await shot(window, '02-long-text-in-place');
  assert.ok(Math.abs(panelBox.x - cellBox.x) < 2 && Math.abs(panelBox.y - cellBox.y) < 2, `the box sits on the cell: ${JSON.stringify({ cellBox, panelBox })}`);
  assert.ok(panelBox.height > cellBox.height * 2, 'the box grows over the cells below');
  await window.keyboard.type(' Extra.');
  await shot(window, '02-long-text-in-place');
  await window.keyboard.press('Escape');
  await box.waitFor({ state: 'detached', timeout: flow.WAIT_MS });
  assert.equal(readJson(project, 'src/data/faqs.json')[0].answer, flow.FAQS[0].answer, 'Escape restores');
  // Typing on the chosen cell replaces its text; Shift+Enter is a new line; Enter saves and moves down.
  await window.keyboard.type('First line');
  await box.waitFor({ timeout: flow.WAIT_MS });
  await window.keyboard.press('Shift+Enter');
  await window.keyboard.type('Second line');
  await window.keyboard.press('Enter');
  await until(
    'the long text saved',
    () => readJson(project, 'src/data/faqs.json')[0].answer,
    (answer) => answer === 'First line\nSecond line',
  );
  const active = await window.$eval('.cms-table-cell.is-active', (element) => element.getAttribute('data-column'));
  assert.equal(active, 'answer');
  // A press elsewhere saves too.
  await window.keyboard.press('Enter');
  await box.waitFor({ timeout: flow.WAIT_MS });
  await window.keyboard.type(' More');
  await window.mouse.click(1400, 600);
  await until(
    'click-away saved',
    () => readJson(project, 'src/data/faqs.json')[1].answer,
    (answer) => answer === 'Yes, within thirty days. More',
  );
  console.log('long text: ok');
}

// A date, a picture and rich text open their own editor in a panel anchored to the cell, never a modal.
async function anchoredEditors(window, project) {
  for (const key of ['released', 'photo', 'body', 'tags']) {
    const target = cell(window, 0, key);
    await target.dblclick();
    const panel = window.locator('.cms-grid-draft');
    await panel.waitFor({ timeout: flow.WAIT_MS });
    assert.equal(await popupDialogsOpen(window), 0, `${key}: no modal dialog`);
    const cellBox = await target.boundingBox();
    const panelBox = await panel.boundingBox();
    assert.ok(
      Math.abs(panelBox.y - cellBox.y) < 4 || panelBox.y + panelBox.height <= cellBox.y + cellBox.height + 4,
      `${key}: the panel is anchored to its cell`,
    );
    if (key === 'body') {
      assert.ok((await panel.locator('[role="toolbar"], .html-toolbar').count()) > 0, 'rich text keeps its toolbar');
      await shot(window, '03-rich-text-anchored');
    }
    await window.keyboard.press('Escape');
    await panel.waitFor({ state: 'detached', timeout: flow.WAIT_MS });
  }
  assert.deepEqual(readJson(project, 'src/data/products.json')[0].tags, ['summer', 'cotton'], 'Escape saved nothing');
  console.log('anchored editors: ok');
}

async function openPanel(window, label) {
  const button = label === 'Views' ? window.locator('.cms-grid-view-button') : window.locator(`.cms-grid-bar button[aria-label^="${label}"]`);
  if ((await button.getAttribute('aria-expanded')) !== 'true') {
    await button.click();
  }
  await window.locator('.cms-grid-panel').waitFor({ timeout: flow.WAIT_MS });
}

async function chooseDropdown(window, trigger, option) {
  await trigger.click();
  try {
    const words = option.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    await window
      .locator('.dd-option, [role="option"]')
      .filter({ hasText: new RegExp(`^\\s*${words}\\s*$`) })
      .first()
      .click({ timeout: 5_000 });
  } catch (error) {
    await shot(window, 'failed-dropdown');
    console.log(
      await window.$$eval('[role="option"], [role="listbox"]', (nodes) => nodes.map((node) => `${node.getAttribute('role')}:${node.textContent}`).join(' | ')),
    );
    throw error;
  }
}

// Fields, sort, filter, group and row height change the view on screen.
async function viewControls(window, project) {
  await openPanel(window, 'Fields');
  await shot(window, '04-fields-menu');
  await window.locator('.cms-grid-panel [role="switch"][aria-label="Show Photo"]').click();
  await window.keyboard.press('Escape');
  assert.ok(!(await headerNames(window)).includes('Photo'), 'Photo is hidden');
  await openPanel(window, 'Sort');
  await window.locator('.cms-grid-add').click();
  await chooseDropdown(window, window.locator('.cms-grid-panel .cms-grid-field-dropdown').first(), 'Price');
  await chooseDropdown(window, window.locator('.cms-grid-panel .cms-grid-direction-dropdown').first(), '9 → 1');
  await shot(window, '05-sort-open');
  await window.keyboard.press('Escape');
  const titles = () =>
    window.$$eval(
      '.cms-table-row:not(.cms-table-head) [data-column="title"] .cms-table-name, .cms-table-row:not(.cms-table-head) .cms-table-title .cms-table-text',
      (cells) => cells.map((cell) => cell.textContent),
    );
  assert.deepEqual(await titles(), ['Wool coat', 'Linen shirt', 'Canvas tote']);
  await openPanel(window, 'Filter');
  await window.locator('.cms-grid-add').click();
  await chooseDropdown(window, window.locator('.cms-grid-panel .cms-grid-field-dropdown').first(), 'Price');
  await chooseDropdown(window, window.locator('.cms-grid-panel .cms-grid-operator-dropdown').first(), '<');
  await window.locator('.cms-grid-panel .cms-grid-value-input').fill('100');
  await shot(window, '06-filter-open');
  await window.keyboard.press('Escape');
  assert.deepEqual(await titles(), ['Linen shirt', 'Canvas tote']);
  assert.ok((await window.locator('.cms-grid-bar button[aria-label="Filtered by 1 field"]').count()) === 1, 'the filter says how many');
  await window.locator('.cms-table-head [data-column="live"] .cms-table-heading-button').click();
  await window.getByRole('menuitem', { name: 'Group by this field' }).click();
  assert.equal(await window.locator('.cms-table-group').count(), 1);
  await window.locator('.cms-grid-bar button[aria-label="Row height"]').click();
  await window
    .getByRole('menuitemradio', { name: 'Tall' })
    .or(window.getByRole('menuitem', { name: 'Tall' }))
    .first()
    .click();
  assert.ok(await window.locator('.cms-table-view.is-rows-tall').count(), 'tall rows');
  console.log('view controls: ok');
}

// A field's header drags sideways to move its column, with a bar where it lands; Alt+arrow moves it from the keyboard.
async function headerDrag(window) {
  const before = await headerNames(window);
  const source = await window.locator('.cms-table-head [data-column="price"]').boundingBox();
  const target = await window.locator('.cms-table-head [data-column="colour"]').boundingBox();
  await window.mouse.move(source.x + 30, source.y + source.height / 2);
  await window.mouse.down();
  for (let step = 1; step <= 12; step++) {
    await window.mouse.move(source.x + 30 + ((target.x + target.width - 10 - source.x - 30) * step) / 12, source.y + source.height / 2);
  }
  assert.equal(await window.locator('.cms-table-drop-bar').count(), 1, 'a bar shows where it lands');
  await shot(window, '07-header-drag');
  await window.mouse.up();
  const after = await headerNames(window);
  assert.notDeepEqual(after, before);
  assert.ok(after.indexOf('Price') > after.indexOf('Colour'), `Price moved after Colour: ${after.join(', ')}`);
  await window.locator('.cms-table-head [data-column="price"] .cms-table-heading-button').focus();
  await window.keyboard.press('Alt+ArrowLeft');
  const keyed = await headerNames(window);
  assert.equal(keyed.indexOf('Price'), after.indexOf('Price') - 1, 'Alt+Left moves it one place');
  console.log('header drag: ok');
}

// Unsaved changes show Save and Revert; Save writes the shared file; a relaunch restores the view.
async function savedViews(window, project) {
  await window.locator('.cms-grid-unsaved').waitFor({ timeout: flow.WAIT_MS });
  await shot(window, '08-unsaved-view');
  await window.locator('.cms-grid-unsaved button.primary').click();
  const file = await until(
    'the views file',
    () => (fs.existsSync(path.join(project, '.stacki/cms-views.json')) ? readJson(project, '.stacki/cms-views.json') : undefined),
    (value) => value !== undefined,
  );
  const saved = file.collections['local:data/products.json']?.views[0];
  assert.ok(saved, `views saved for products: ${Object.keys(file.collections).join(', ')}`);
  assert.deepEqual(saved.hidden, ['photo']);
  assert.deepEqual(saved.sorts, [{ field: 'price', direction: 'descending' }]);
  assert.equal(saved.rowHeight, 'tall');
  assert.equal(saved.group.field, 'live');
  console.log('saved views: ok');
}

// A field pinned from its header menu stays put as the table scrolls sideways.
async function pinning(window) {
  await window.locator('.cms-table-head [data-column="colour"] .cms-table-heading-button').click();
  await window.getByRole('menuitem', { name: 'Pin to the left' }).click();
  const pinned = window.locator('.cms-table-head [data-column="colour"]');
  assert.ok((await pinned.getAttribute('class')).includes('cms-table-pinned'), 'Colour is pinned');
  const before = await pinned.boundingBox();
  await window.$eval('.cms-table-scroller', (scroller) => {
    scroller.scrollLeft = 600;
  });
  await window.waitForTimeout(100);
  const after = await pinned.boundingBox();
  assert.ok(Math.abs(after.x - before.x) < 1, `a pinned column stays put: ${before.x} → ${after.x}`);
  const slug = await window.locator('.cms-table-head [data-column="slug"]').boundingBox();
  assert.ok(slug.x >= after.x + after.width - 1 || slug.x + slug.width <= after.x, 'columns pass under the pinned one');
  await window.$eval('.cms-table-scroller', (scroller) => {
    scroller.scrollLeft = 0;
  });
  await window.locator('.cms-grid-unsaved button.primary').click();
  await window.locator('.cms-grid-unsaved').waitFor({ state: 'detached', timeout: flow.WAIT_MS });
  console.log('pinning: ok');
}

// Views are added, renamed, duplicated and deleted (with the app's own confirmation), all in the shared file.
async function namedViews(window, project) {
  const views = () => readJson(project, '.stacki/cms-views.json').collections['local:data/products.json'].views.map((view) => view.name);
  await openPanel(window, 'Views');
  await window.locator('.cms-grid-view-add input').fill('Summer');
  await window.keyboard.press('Enter');
  await until('a view added', views, (names) => names.includes('Summer'));
  assert.equal(await window.locator('.cms-grid-view-current').textContent(), 'Summer', 'the new view is open');
  assert.equal(await window.locator('.cms-table-group').count(), 0, 'a new view starts plain');
  await openPanel(window, 'Views');
  await window.locator('.cms-grid-panel button[aria-label="Rename Summer"]').click();
  await window.locator('.cms-grid-view-rename').fill('Summer picks');
  await window.keyboard.press('Enter');
  await until('the view renamed', views, (names) => names.includes('Summer picks'));
  await window.locator('.cms-grid-panel button[aria-label="Duplicate Summer picks"]').click();
  await until('the view duplicated', views, (names) => names.includes('Summer picks copy'));
  await openPanel(window, 'Views').catch(() => undefined);
  await window.locator('.cms-grid-panel button[aria-label="Delete Summer picks copy"]').click();
  await window.locator('dialog[open] button.danger, dialog[open] button.primary').last().click();
  await until('the copy deleted', views, (names) => !names.includes('Summer picks copy'));
  await openPanel(window, 'Views').catch(() => undefined);
  await window.locator('.cms-grid-view-choose', { hasText: 'Grid view' }).click();
  console.log('named views: ok');
}

// After a relaunch the saved view is back; a field it names that is gone is left out with one toast, no crash.
async function restored(window) {
  await openCollection(window, 'products');
  const names = await headerNames(window);
  assert.ok(!names.includes('Photo'), 'still hidden');
  assert.equal(names[1], 'Colour', 'still pinned first');
  assert.ok(await window.locator('.cms-table-view.is-rows-tall').count(), 'still tall');
  assert.equal(await window.locator('.cms-table-group').count(), 1, 'still grouped');
  await window.getByText('This view used 1 field that no longer exists', { exact: false }).first().waitFor({ timeout: flow.WAIT_MS });
  assert.equal(await window.locator('.cms-grid-unsaved').count(), 0, 'nothing unsaved after a relaunch');
  await shot(window, '09-restored-view');
  console.log('restored: ok');
}

// 5,000 rows open, sort and scroll inside a budget, drawing a bounded number of rows.
async function bigCollection(window, results) {
  const started = Date.now();
  await openCollection(window, 'big');
  await window.locator('.cms-table-row:not(.cms-table-head) [data-column="name"]').first().waitFor({ timeout: flow.WAIT_MS });
  results.bigOpenMs = Date.now() - started;
  const drawn = await window.locator('.cms-table-row:not(.cms-table-head)').count();
  assert.ok(drawn <= 170, `${drawn} rows drawn of ${flow.BIG_ROWS}`);
  await window.locator('.cms-table-head [data-column="score"] .cms-table-heading-button').click();
  const sortStarted = Date.now();
  await window.getByRole('menuitem', { name: '9 → 1' }).click();
  await until(
    'the 5,000 rows sorted',
    () => window.$eval('.cms-table-row:not(.cms-table-head) [data-column="score"]', (cell) => cell.textContent.trim()),
    (text) => text === '999',
  );
  results.bigSortMs = Date.now() - sortStarted;
  await window.$eval('.cms-table-scroller', (scroller) => {
    scroller.scrollTop = scroller.scrollHeight;
  });
  await until(
    'the last rows drawn',
    () => window.$$eval('.cms-table-row:not(.cms-table-head) [data-column="score"]', (cells) => cells.map((cell) => cell.textContent.trim()).at(-1)),
    (text) => text === '0',
  );
  assert.ok(results.bigOpenMs < flow.OPEN_BUDGET_MS, `opened in ${results.bigOpenMs} ms`);
  assert.ok(results.bigSortMs < flow.SORT_BUDGET_MS, `sorted in ${results.bigSortMs} ms`);
  await window.locator('.cms-grid-unsaved button:not(.primary)').click();
  console.log(`big collection: ok (open ${results.bigOpenMs} ms, sort ${results.bigSortMs} ms)`);
}

// A narrow table (a small window with the CMS list open): the view bar keeps its icons and drops their words, the
// pinned title narrows and the grid scrolls both ways. A phone's own layout is Studio's (the Desktop window keeps its
// panels), checked there.
async function phone(window) {
  await window.setViewportSize({ width: 900, height: 760 });
  await window.waitForTimeout(300);
  const labels = await window.$$eval('.cms-grid-bar-label', (spans) => spans.filter((span) => getComputedStyle(span).display !== 'none').length);
  assert.equal(labels, 0, 'a narrow table shows the view bar as icons');
  await shot(window, '10-narrow-table');
  console.log('narrow table: ok');
}

module.exports = { run };
