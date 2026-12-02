// Goal: "Parts you use" reads what of a package a file imports, from the text alone, and tells a subpath the installed
// version does not ship. Subpath imports (one, several), named imports with aliases (the imported name counts, not
// the alias), default and namespace imports, re-exports, side-effect imports, dynamic import() and require() with a
// string literal, scoped packages, GSAP's registered plugins (several, a spread skipped, only when GSAP is imported),
// `astro:*` belonging to no package; an exports map's exact keys and one-star patterns, a conditions-only map and a
// package without one; and the scan's results on a stand-in site, bounded, with a package that has no subpath
// showing no parts; where each part is named (its offsets, so a "Used in" row opens at the token), and the line
// and column the scan reports for each file. Method: the pure functions on hand-written sources, then the real service on a stand-in site whose
// node_modules holds small fixture packages. Nothing runs and nothing reaches the network.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clauseNames, importParts, registeredPlugins, shipsSubpath, wordOffset } from '#dist/electron/project/packages/importParts.js';
import { lineStarts, spotAt } from '#dist/electron/project/packages/textSpots.js';
import { plainTextPort } from '#dist/electron/project/changeSteps/textFiles.js';
import { memoryOnly } from '#dist/electron/project/packages/packagesMemory.js';
import { PackagesService } from '#dist/electron/project/packages/packagesService.js';
import { parsePackagesState } from '#dist/shared/properties/packages/packagesReplies.js';
import { standInSite } from '../../../helpers/packagesStandIn.ts';

const names = (text: string) => importParts(text).map((part) => `${part.packageName}:${part.name}:${part.kind}`);

test('subpaths, single and several, and the names imported from them', () => {
  assert.deepEqual(names(`import { SplitText } from "gsap/SplitText";`), ['gsap:SplitText:subpath']);
  assert.deepEqual(names(`import { gsap } from 'gsap';\nimport { ScrollTrigger } from 'gsap/ScrollTrigger';\nimport debounce from 'lodash/debounce';`), [
    'gsap:gsap:binding',
    'gsap:ScrollTrigger:subpath',
    'lodash:debounce:subpath',
  ]);
  assert.deepEqual(names(`import { SplitText as ST } from 'gsap/SplitText';\nimport { Flip as F, Draggable } from 'gsap/all';`), [
    'gsap:SplitText:subpath',
    'gsap:all:subpath',
    'gsap:Flip:binding',
    'gsap:Draggable:binding',
  ]);
});

test('default, namespace, re-export, side-effect, dynamic import() and require()', () => {
  assert.deepEqual(names(`import Lenis from 'lenis';`), ['lenis:Lenis:binding']);
  assert.deepEqual(names(`import * as THREE from 'three';`), [], 'a namespace import is the package itself');
  assert.deepEqual(names(`import * as Addons from 'three/addons/controls/OrbitControls.js';`), ['three:addons/controls/OrbitControls.js:subpath']);
  assert.deepEqual(names(`export { motion } from 'motion/react';`), ['motion:react:subpath', 'motion:motion:binding']);
  assert.deepEqual(names(`import 'swiper/css';`), ['swiper:css:subpath']);
  assert.deepEqual(names(`const { Observer } = await import('gsap/Observer');`), ['gsap:Observer:subpath']);
  assert.deepEqual(names(`const _ = require('lodash/fp');`), ['lodash:fp:subpath']);
  assert.deepEqual(names('const module = await import(`gsap/${name}`);'), [], 'a template is not a literal');
  assert.deepEqual(names(`import type { Options } from 'lenis';`), ['lenis:Options:binding']);
});

test('scoped packages, astro:* and relative imports', () => {
  assert.deepEqual(names(`import mdx from '@astrojs/mdx';\nimport { thing } from '@scope/pkg/deep/part';`), [
    '@astrojs/mdx:mdx:binding',
    '@scope/pkg:deep/part:subpath',
    '@scope/pkg:thing:binding',
  ]);
  assert.deepEqual(names(`import { getCollection } from 'astro:content';\nimport { z } from 'astro/zod';`), ['astro:zod:subpath', 'astro:z:binding']);
  assert.deepEqual(names(`import Card from '../components/Card.astro';\nimport x from '/abs/x';`), []);
});

test('GSAP plugins: several, a spread skipped, only where GSAP is imported', () => {
  assert.deepEqual(registeredPlugins(`gsap.registerPlugin(SplitText, ScrollTrigger, ...more)`), ['SplitText', 'ScrollTrigger']);
  assert.deepEqual(registeredPlugins(`gsap . registerPlugin( Flip )\ngsap.registerPlugin(Flip)`), ['Flip']);
  assert.deepEqual(names(`import { gsap } from 'gsap';\nimport { SplitText } from 'gsap/SplitText';\ngsap.registerPlugin(SplitText, CustomEase);`), [
    'gsap:gsap:binding',
    'gsap:SplitText:subpath',
    'gsap:CustomEase:plugin',
  ]);
  assert.deepEqual(names(`gsap.registerPlugin(CustomEase);`), [], 'no gsap import: not attributed');
});

test('clause names: imported names, never aliases or keywords', () => {
  assert.deepEqual(clauseNames('Default, { a, b as c, default as d, type T }'), ['Default', 'a', 'b', 'T']);
  assert.deepEqual(clauseNames('* as ns'), ['ns']);
  assert.deepEqual(clauseNames('{ }'), []);
});

test('a file with hundreds of imports is read within its bound', () => {
  const text = Array.from({ length: 2000 }, (_, index) => `import x${index} from 'pkg-${index}/part';`).join('\n');
  assert.ok(importParts(text).length <= 2 * 400, '400 statements at most, a subpath and a name each');
});

test('shipped subpaths: exact keys, one-star patterns, conditions only, no exports', () => {
  const none = () => false;
  const exportsMap = { exports: { '.': './index.js', './SplitText': './SplitText.js', './dist/*': './dist/*.js', './utils/*.js': './u/*.js' } };
  assert.equal(shipsSubpath(exportsMap, 'SplitText', none), true);
  assert.equal(shipsSubpath(exportsMap, 'dist/ScrollTrigger', none), true);
  assert.equal(shipsSubpath(exportsMap, 'utils/a.js', none), true);
  assert.equal(shipsSubpath(exportsMap, 'utils/a', none), false);
  assert.equal(shipsSubpath(exportsMap, 'MorphSVGPlugin', none), false);
  assert.equal(shipsSubpath({ exports: { import: './a.mjs', require: './a.cjs' } }, 'x', none), false, 'conditions only: the root alone');
  assert.equal(shipsSubpath({ exports: './index.js' }, 'x', none), false);
  const files = new Set(['SplitText.js', 'dist/index.js']);
  assert.equal(
    shipsSubpath({ name: 'gsap' }, 'SplitText', (file) => files.has(file)),
    true,
    'no exports: the files decide',
  );
  assert.equal(
    shipsSubpath({ name: 'gsap' }, 'dist', (file) => files.has(file)),
    true,
  );
  assert.equal(
    shipsSubpath({ name: 'gsap' }, 'MorphSVGPlugin', (file) => files.has(file)),
    false,
  );
  assert.throws(() => shipsSubpath({}, '', none), /names something/);
});

test('on a stand-in site: parts per package, the missing one marked, none for a package used whole', async (context) => {
  const site = standInSite(context, {
    library: {},
    dependencies: { astro: '^7.4.13', gsap: '^3.12.0', lenis: '^1.0.0' },
    installed: { astro: '7.4.13', gsap: '3.12.5', lenis: '1.0.0' },
    files: {
      'astro.config.mjs': 'export default {};\n',
      'node_modules/gsap/SplitText.js': 'export const SplitText = {};\n',
      'node_modules/gsap/ScrollTrigger.js': 'export const ScrollTrigger = {};\n',
      'src/components/global/Motion.astro': `---\nimport { gsap } from 'gsap';\nimport { SplitText } from 'gsap/SplitText';\nimport { MorphSVGPlugin } from 'gsap/MorphSVGPlugin';\ngsap.registerPlugin(SplitText, MorphSVGPlugin);\n---\n`,
      'src/components/content/Motion.astro': `---\nimport { ScrollTrigger } from 'gsap/ScrollTrigger';\n---\n`,
      'src/pages/index.astro': `---\nimport Lenis from 'lenis';\nimport { gsap } from 'gsap';\n---\n`,
    },
    astro: 'none',
  });
  const service = new PackagesService({
    run: async () => assert.fail('nothing runs'),
    cli: (bin, args) => [bin, args],
    fetch: async () => assert.fail('no network'),
    memory: memoryOnly(),
    textPort: plainTextPort,
    nodeVersion: async () => '22.23.4',
    managerVersion: async () => '10.9.9',
    history: { packageFiles: async () => 'clean', unsaved: async () => false, savePoint: async () => undefined },
    restartPreview: () => undefined,
    now: Date.now,
    homePath: undefined,
  });
  const read = await service.read(site.root, { packages: true, code: true });
  assert.ok(read.ok);
  const state = parsePackagesState(JSON.parse(JSON.stringify(read.value)));
  const gsap = state.packages.find((row) => row.name === 'gsap');
  assert.ok(gsap);
  const parts = new Map(gsap.parts.map((part) => [part.name, part]));
  assert.equal(parts.get('gsap')?.files.length, 2, 'the most used part first, with both files');
  assert.equal(gsap.parts[0]?.name, 'gsap');
  assert.equal(parts.get('SplitText')?.kind, 'subpath');
  assert.equal(parts.get('SplitText')?.missing, false);
  assert.equal(parts.get('MorphSVGPlugin')?.missing, true, 'not in the installed copy: marked, nothing more claimed');
  assert.equal(parts.get('ScrollTrigger')?.missing, false);
  assert.deepEqual(state.packages.find((row) => row.name === 'lenis')?.parts, [], 'used whole: no parts block');
  assert.equal(gsap.useFiles.length, 3);
  assert.equal(gsap.useFilesMore, 0);
  // Where: the specifier's own line and column, so the code window opens on the token.
  const motion = gsap.useFiles.find((file) => file.path === 'src/components/global/Motion.astro');
  assert.deepEqual(motion?.spots, [
    { line: 2, column: 23 },
    { line: 3, column: 28 },
    { line: 4, column: 33 },
  ]);
  const lenis = state.packages.find((row) => row.name === 'lenis');
  assert.deepEqual(lenis?.useFiles, [{ path: 'src/pages/index.astro', spots: [{ line: 2, column: 20 }] }]);
  // A part is placed where it is named, in reading order: the imported name, the subpath, and registerPlugin.
  assert.deepEqual(parts.get('SplitText')?.files[0]?.spots, [
    { line: 3, column: 10 },
    { line: 3, column: 28 },
    { line: 5, column: 21 },
  ]);
  assert.deepEqual(parts.get('MorphSVGPlugin')?.files[0]?.spots, [
    { line: 4, column: 10 },
    { line: 4, column: 33 },
    { line: 5, column: 32 },
  ]);
});

test('offsets: where each part is named, in reading order and bounded', () => {
  const text = `import { gsap } from 'gsap';\nimport { SplitText } from "gsap/SplitText";\ngsap.registerPlugin(SplitText, Flip);`;
  const found = new Map(importParts(text).map((part) => [part.name, part.offsets]));
  assert.deepEqual(found.get('gsap'), [text.indexOf('gsap }')]);
  assert.deepEqual(found.get('SplitText'), [text.indexOf('SplitText'), text.indexOf('gsap/SplitText'), text.lastIndexOf('SplitText')]);
  assert.deepEqual(found.get('Flip'), [text.indexOf('Flip')]);
  const many = Array.from({ length: 50 }, () => `import { a } from 'pkg';`).join('\n');
  assert.equal(importParts(many).find((part) => part.name === 'a')?.offsets.length, 20, 'spotsPerFileMax places per part and file');
  assert.equal(wordOffset('xgsap gsap', 'gsap'), 6, 'a whole word, not a piece of another');
  assert.equal(wordOffset('gsapx', 'gsap'), -1);
  assert.throws(() => wordOffset('a', ''), /a word has characters/);
});

test('line and column of an offset: first line, a later line, CRLF, the last character', () => {
  const text = 'ab\ncd\r\nef';
  const starts = lineStarts(text);
  assert.deepEqual(starts, [0, 3, 7]);
  assert.deepEqual(spotAt(starts, 0), { line: 1, column: 1 });
  assert.deepEqual(spotAt(starts, 4), { line: 2, column: 2 });
  assert.deepEqual(spotAt(starts, 7), { line: 3, column: 1 });
  assert.deepEqual(spotAt(starts, text.length - 1), { line: 3, column: 2 });
  assert.deepEqual(lineStarts(''), [0]);
  assert.throws(() => spotAt(starts, -1), /not negative/);
  assert.throws(() => spotAt(starts, 1.5), /whole number/);
  assert.throws(() => spotAt([1], 0), /first line starts at 0/);
});
