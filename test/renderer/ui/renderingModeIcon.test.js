// Goal: pin the one rendering-mode icon table (src/ui/renderingModeIcon.tsx). A page built once (SSG) wears the page
// outline (Central's `file`); a page built on each visit (SSR) wears Central's `zap` bolt (component set 6523:55309,
// variants 6523:55358 at 12-16px and 6523:55388 above), drawn in currentColor; and every other value (the scan's
// "unknown" for a mode set in code, undefined, a misspelt or non-string mode) falls back to the static page icon, so
// nothing claims to be built on each visit unless the scan says "server". Every place that shows a mode draws it
// through this table, so it is also checked that no shared panel still reaches for the old server outline to mean SSR.
// Method: bundle the real module with esbuild for Node, render each mapping to static markup and read the
// `data-central-icon` name and the drawing; then scan the sources that show a mode for a direct ServerIcon use.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const esbuild = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

async function loadTable() {
  const { outputFiles } = await esbuild.build({
    entryPoints: [repoPath('src/ui/renderingModeIcon.tsx')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    external: ['react', 'react/jsx-runtime', 'react-dom/server'],
    write: false,
  });
  const bundled = outputFiles[0];
  assert.ok(bundled);
  const filename = repoPath('node_modules/.stacki-test/rendering-mode-icon.cjs');
  const bundleModule = { exports: {} };
  new Function('require', 'module', 'exports', bundled.text)(createRequire(filename), bundleModule, bundleModule.exports);
  const { renderToStaticMarkup } = createRequire(filename)('react-dom/server');
  return { table: bundleModule.exports, render: (mode, size) => renderToStaticMarkup(bundleModule.exports.renderingModeIcon(mode, size)) };
}

const iconName = (markup) => /data-central-icon="([^"]+)"/.exec(markup)?.[1];

test('a page built once wears the page outline', async () => {
  const { render, table } = await loadTable();
  assert.equal(table.renderingModeLook('static'), 'static');
  assert.equal(iconName(render('static', 13)), 'file');
  assert.equal(iconName(render('static', 12)), 'file');
});

test('a page built on each visit wears the Central zap bolt in currentColor, at both stroke weights', async () => {
  const { render, table } = await loadTable();
  assert.equal(table.renderingModeLook('server'), 'server');
  const compact = render('server', 12);
  assert.equal(iconName(compact), 'zap');
  assert.match(compact, /stroke="currentColor"/);
  assert.match(compact, /stroke-width="1.5"/);
  assert.match(compact, /d="M3.7906 14.4661L12.3384 2.07183/);
  const standard = render('server', 20);
  assert.equal(iconName(standard), 'zap');
  assert.match(standard, /d="M3.55071 14.7133L12.5904 1.79945/);
  assert.notEqual(iconName(compact), iconName(render('static', 12)), 'the two modes never share an icon');
});

test('an unknown or invalid mode falls back to the static page icon', async () => {
  const { render, table } = await loadTable();
  for (const mode of ['unknown', undefined, '', 'Server', 'SSR', 'edge', 1, true, {}, ['server']]) {
    assert.equal(table.renderingModeLook(mode), 'static', `look of ${JSON.stringify(mode)}`);
    assert.equal(iconName(render(mode, 12)), 'file', `icon of ${JSON.stringify(mode)}`);
  }
});

test('a size that is not a positive number is a programmer error', async () => {
  const { table } = await loadTable();
  assert.throws(() => table.renderingModeIcon('server', 0), /Assertion failed: Rendering icon size is positive/);
  assert.throws(() => table.renderingModeIcon('server', Number.NaN), /Assertion failed: Rendering icon size is finite/);
});

test('every place that shows a rendering mode draws it through the shared table', () => {
  const sources = [
    'src/features/pages/rendering/RenderingField.tsx',
    'src/features/pages/rendering/ServerPageMark.tsx',
    'src/features/configOptions/hosting/HostingRows.tsx',
    'src/features/sitemap/PageRows.tsx',
  ];
  for (const source of sources) {
    const text = fs.readFileSync(repoPath(source), 'utf8');
    assert.match(text, /renderingModeIcon\(/, `${source} draws the mode through renderingModeIcon`);
    assert.doesNotMatch(text, /<ServerIcon\b/, `${source} does not draw the server outline for a mode`);
  }
});
