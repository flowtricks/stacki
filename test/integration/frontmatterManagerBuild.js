// Goal: a page the Frontmatter manager edited still builds with Astro, to exactly the HTML the same page written by
// hand builds to: a rename of an asset and of a component (with its tags), a switch of an asset's file and a move of
// an import change the source and nothing the site depends on.
//
// Method: two copies of the Studio fixture's Lumos site (Astro 7) in a temporary directory, never the owner's
// projects. In one, the home page is edited by planManagerEdit, the panel's one entry, step by step, each step
// parsed again with main's parser before the next. In the other, the expected page is written as text. Both are
// built with the fixture's own `astro build`, and the built home pages must be byte-identical. Outside the gate (it
// runs two Astro builds): `node test/integration/frontmatterManagerBuild.js`.
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoPath } = require('../helpers/sources.js');
const load = require('../helpers/rendererModule');
const { parsePage } = require(repoPath('dist/electron/parse/astroParser.js'));
const { planManagerEdit } = load('shared/engine/frontmatterManager/managerEdit.ts');
const { readInventory } = load('shared/engine/frontmatterManager/readInventory.ts');

const SITE = repoPath('studio/test/fixtures/site');

const BEFORE = `---
import Layout from "@/layouts/BaseLayout.astro";
import Section from "@/components/wrapper/Section.astro";
import Heading from "@/components/typography/Heading.astro";
import arrow from "@/assets/icons/arrow.svg";
import check from "@/assets/icons/check.svg";

const options = ["Designer", "Developer"];
---
<Layout theme="dark">
  <Section>
    <Heading tag="h1">Frontmatter</Heading>
    <img src={arrow.src} alt="" width="24" height="24" />
    <img src={check.src} alt="" width="24" height="24" />
    <ul>{options.map((arrow) => <li>{arrow}</li>)}</ul>
  </Section>
</Layout>
`;

const EXPECTED = `---
import Layout from "@/layouts/BaseLayout.astro";
import Block from "@/components/wrapper/Section.astro";
import Heading from "@/components/typography/Heading.astro";
import check from "@/assets/icons/close.svg";
import arrowIcon from "@/assets/icons/arrow.svg";

const options = ["Designer", "Developer", "Writer"];
---
<Layout theme="dark">
  <Block>
    <Heading tag="h1">Frontmatter</Heading>
    <img src={arrowIcon.src} alt="" width="24" height="24" />
    <img src={check.src} alt="" width="24" height="24" />
    <ul>{options.map((arrow) => <li>{arrow}</li>)}</ul>
  </Block>
</Layout>
`;

function fileOf(source) {
  const parsed = parsePage(source, { locs: true });
  assert.equal(parsed.editable, true, parsed.reason);
  return { source, model: parsed.model };
}

function edit(source, operation) {
  const result = planManagerEdit(fileOf(source), operation);
  assert.equal(result.ok, true, JSON.stringify(result.problem));
  return result.text;
}

function importRef(source, spec) {
  const entry = readInventory(fileOf(source)).imports.find((candidate) => candidate.spec === spec);
  assert.ok(entry, `the page imports ${spec}`);
  return { order: entry.order, spec };
}

function site(root, name, page) {
  const project = path.join(root, name);
  fs.mkdirSync(project, { recursive: true });
  for (const entry of ['src', 'public']) {
    fs.cpSync(path.join(SITE, entry), path.join(project, entry), { recursive: true });
  }
  for (const file of ['package.json', 'astro.config.mjs', 'tsconfig.json']) {
    fs.copyFileSync(path.join(SITE, file), path.join(project, file));
  }
  const cloned = childProcess.spawnSync('cp', ['-c', '-R', path.join(SITE, 'node_modules'), path.join(project, 'node_modules')], { stdio: 'inherit' });
  assert.equal(cloned.status, 0, 'the fixture packages were cloned');
  fs.writeFileSync(path.join(project, 'src/pages/index.astro'), page);
  const built = childProcess.spawnSync(path.join(project, 'node_modules/.bin/astro'), ['build'], {
    cwd: project,
    encoding: 'utf8',
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
  });
  assert.equal(built.status, 0, `astro build of ${name} failed:\n${built.stdout}\n${built.stderr}`);
  return fs.readFileSync(path.join(project, 'dist/index.html'), 'utf8');
}

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-frontmatter-build-')));
try {
  let page = BEFORE;
  page = edit(page, { kind: 'rename', from: 'arrow', to: 'arrowIcon' });
  page = edit(page, { kind: 'switch-source', entry: importRef(page, '@/assets/icons/check.svg'), spec: '@/assets/icons/close.svg' });
  page = edit(page, { kind: 'rename', from: 'Section', to: 'Block' });
  page = edit(page, { kind: 'move-import', from: importRef(page, '@/assets/icons/arrow.svg'), to: importRef(page, '@/assets/icons/close.svg') });
  page = edit(page, { kind: 'value', name: 'options', text: '["Designer", "Developer", "Writer"]' });
  assert.equal(page, EXPECTED, 'The edited page is the page written by hand');
  const edited = site(root, 'edited', page);
  const expected = site(root, 'expected', EXPECTED);
  assert.equal(edited, expected, 'Both build to the same HTML');
  assert.ok(edited.includes('<li>Writer</li>'), 'The new item is on the built page');
  console.log(`PASS the edited page builds to the expected HTML (${edited.length} characters)`);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
