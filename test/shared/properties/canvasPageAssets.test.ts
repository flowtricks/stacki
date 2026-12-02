// Goal: what a page gives a component beyond attributes and inline styles (its stylesheets, SVG definitions, module
// scripts and inherited properties, shared/properties/canvasPageAssets.ts) reaches the canvas page only as addresses it
// may load, markup that cannot run, scripts of the project's own and values that stay one declaration.
// Method: each parser with known-good input, then each known-bad shape and each bound just past its limit (the limit
// itself accepted); the predicates with the edge cases that sit on the valid/invalid line.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CANVAS_ASSET_LIMITS,
  canvasAddress,
  canvasDefinitionSafe,
  canvasModuleId,
  canvasScriptAddress,
  canvasVariableName,
  canvasVariableValue,
  parseCanvasDefinitions,
  parseCanvasScripts,
  parseCanvasSheets,
  parseCanvasVariables,
} from '#dist/shared/properties/canvasPageAssets.js';

test('addresses: a dev server path or an http(s) URL, nothing that leaves the attribute or the origin unsaid', () => {
  for (const good of ['/src/a.css', '/@fs/Users/me/My%20Site/a.css', 'https://fonts.example/css?family=Inter', 'http://127.0.0.1:4321/a.css']) {
    assert.equal(canvasAddress(good), true, good);
  }
  for (const bad of ['', '//evil.example/a.css', 'javascript:alert(1)', 'data:text/css,a', '/a b.css', '/a".css', '/a<b', 'a.css', '/'.padEnd(2049, 'a')]) {
    assert.equal(canvasAddress(bad), false, bad);
  }
});

test('module ids: absolute paths with brackets and spaces, never a quote or a step up', () => {
  for (const good of ['/site/src/pages/[slug].astro?astro&type=style&index=0&lang.css', '/My Sites/src/a (1).css', 'C:/site/src/a.css']) {
    assert.equal(canvasModuleId(good), true, good);
  }
  for (const bad of ['', 'src/a.css', '/site/../etc/a.css', '/a"b.css', '/a\nb.css', '/a<b>.css']) {
    assert.equal(canvasModuleId(bad), false, bad);
  }
});

test('scripts: the project’s own modules only', () => {
  for (const good of ['/src/layouts/Layout.astro?astro&type=script&index=0&lang.ts', '/src/scripts/gsap.ts', '/@fs/site/src/a.ts']) {
    assert.equal(canvasScriptAddress(good), true, good);
  }
  for (const bad of [
    '/@vite/client',
    '/@id/astro:toolbar',
    '/__avb/x.js',
    '/node_modules/gsap/index.js',
    '/@fs/site/node_modules/a.js',
    'https://cdn.example/gsap.js',
    '/public/a.js',
    '/src/../a.js',
  ]) {
    assert.equal(canvasScriptAddress(bad), false, bad);
  }
});

test('definitions: markup that cannot run', () => {
  assert.equal(canvasDefinitionSafe('<clipPath id="wave"><path d="M0,0 Z"></path></clipPath>'), true);
  for (const bad of [
    '<script>x()</script>',
    '<filter onload="x()"></filter>',
    '<foreignObject></foreignObject>',
    '<a href="javascript:x()"></a>',
    '</svg><img>',
    '<style></style>',
    '<![CDATA[x]]>',
  ]) {
    assert.equal(canvasDefinitionSafe(bad), false, bad);
  }
});

test('variables: custom properties and the inherited text properties, one declaration each', () => {
  assert.equal(canvasVariableName('--button-background'), true);
  assert.equal(canvasVariableName('font-size'), true);
  for (const bad of ['display', 'background', '--a b', '--a;', '-x', '--'.padEnd(CANVAS_ASSET_LIMITS.variableNameCharsMax + 1, 'a')]) {
    assert.equal(canvasVariableName(bad), false, bad);
  }
  assert.equal(canvasVariableValue('"Inter", sans-serif'), true);
  for (const bad of ['', 'red; color: blue', 'red } a { b', 'a</style>', 'red !important', '\\7d', 'x'.repeat(CANVAS_ASSET_LIMITS.variableValueCharsMax + 1)]) {
    assert.equal(canvasVariableValue(bad), false, bad);
  }
});

test('the parsers: known-good kept exactly, any bad item refuses the whole list', () => {
  const sheets = [{ href: '/src/a.css', source: '/site/src/a.css' }, { href: '/b.css' }];
  assert.deepEqual(parseCanvasSheets(sheets), sheets);
  for (const bad of [undefined, {}, [1], [{}], [{ href: '//x/a.css' }], [{ href: '/a.css', source: 1 }], [{ href: '/a.css', source: 'rel/a.css' }]]) {
    assert.equal(parseCanvasSheets(bad), undefined, JSON.stringify(bad));
  }
  assert.deepEqual(parseCanvasDefinitions(['<mask id="m"></mask>']), ['<mask id="m"></mask>']);
  assert.equal(parseCanvasDefinitions(['<mask id="m" onclick="x()"></mask>']), undefined);
  assert.equal(parseCanvasDefinitions([1]), undefined);
  assert.deepEqual(parseCanvasScripts(['/src/a.ts']), ['/src/a.ts']);
  assert.equal(parseCanvasScripts(['/src/a.ts', '/@vite/client']), undefined);
  assert.deepEqual(parseCanvasVariables({ '--a': '1px' }), { '--a': '1px' });
  for (const bad of [undefined, [], { '--a': 1 }, { display: 'none' }, { '--a': 'x;y' }]) {
    assert.equal(parseCanvasVariables(bad), undefined, JSON.stringify(bad));
  }
});

test('bounds: one past each limit is refused, the limit itself accepted', () => {
  const list = <T>(count: number, item: T): T[] => Array.from({ length: count }, () => item);
  assert.ok(parseCanvasSheets(list(CANVAS_ASSET_LIMITS.sheetsMax, { href: '/a.css' })));
  assert.equal(parseCanvasSheets(list(CANVAS_ASSET_LIMITS.sheetsMax + 1, { href: '/a.css' })), undefined);
  assert.ok(parseCanvasScripts(list(CANVAS_ASSET_LIMITS.scriptsMax, '/src/a.ts')));
  assert.equal(parseCanvasScripts(list(CANVAS_ASSET_LIMITS.scriptsMax + 1, '/src/a.ts')), undefined);
  assert.ok(parseCanvasDefinitions(list(CANVAS_ASSET_LIMITS.definitionsMax, '<mask></mask>')));
  assert.equal(parseCanvasDefinitions(list(CANVAS_ASSET_LIMITS.definitionsMax + 1, '<mask></mask>')), undefined);
  const big = '<mask>'.padEnd(CANVAS_ASSET_LIMITS.definitionCharsMax, ' ');
  assert.ok(parseCanvasDefinitions([big]));
  assert.equal(parseCanvasDefinitions([big, '<mask></mask>']), undefined);
  const variables = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, index) => [`--v${index}`, '1px']));
  assert.ok(parseCanvasVariables(variables(CANVAS_ASSET_LIMITS.variablesMax)));
  assert.equal(parseCanvasVariables(variables(CANVAS_ASSET_LIMITS.variablesMax + 1)), undefined);
});
