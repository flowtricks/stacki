// Goal: see the insert palette's component cards draw in the real app, and keep screenshots for a person. Every
// project component with a file gets a picture (once every tile timed out: Chromium gives a cross-origin frame
// outside the viewport no animation frames, and the producing frames were parked off screen). A card draws what
// inserting the component writes when .stacki/components.json has a recipe for it (its props and nested children);
// without one, the component's own prop defaults; a required prop that neither gives is filled with sample data.
// "Try with sample data" on a card that still has nothing either draws it or says why in a toast.
//
// Method: a copy of the Studio fixture's Lumos site (its installed packages cloned beside it, copy-on-write on
// macOS) with a few components and recipes written for the checks, never the owner's projects. The built app
// (`npm run build:electron`, `npx vite build`) is launched by Playwright with its own user data directory, a mock
// keychain and hidden windows (test/helpers/hiddenFlowPreload.js), opened on the fixture, and driven with real keys
// and clicks; each card's picture is read from the srcdoc its tile shows. Outside the gate (it starts the dev
// server): `node test/integration/paletteSnapshotFlow.js <screenshot directory>`.
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoPath } = require('../helpers/sources.js');
// Playwright is Studio's dev dependency (its browser tests); Desktop reuses it here rather than adding its own copy.
const { _electron: electron } = require(repoPath('studio/node_modules/playwright'));

const SHOTS = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), 'stacki-palette-snapshot-shots'));
const SITE = repoPath('studio/test/fixtures/site');
const WAIT_MS = 90_000;
// Polls of one second while the tiles render, three at a time: two minutes covers the fixture's forty cards.
const POLLS_MAX = 120;

function writeFixture(project) {
  fs.mkdirSync(project, { recursive: true });
  fs.cpSync(path.join(SITE, 'src'), path.join(project, 'src'), { recursive: true });
  fs.cpSync(path.join(SITE, 'public'), path.join(project, 'public'), { recursive: true });
  for (const file of ['package.json', 'astro.config.mjs', 'tsconfig.json']) {
    fs.copyFileSync(path.join(SITE, file), path.join(project, file));
  }
  const cloned = childProcess.spawnSync('cp', ['-c', '-R', path.join(SITE, 'node_modules'), path.join(project, 'node_modules')], { stdio: 'inherit' });
  assert.equal(cloned.status, 0, 'the fixture packages were cloned');
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
    fs.writeFileSync(path.join(project, file), text);
  };
  // Its own defaults, and no recipe: the card shows them.
  write(
    'src/components/Badge.astro',
    '---\ninterface Props {\n  variant?: "main" | "quiet";\n  text?: string;\n}\nconst { variant = "main", text = "Default badge" } = Astro.props;\n---\n<span class:list={["badge", `is-${variant}`]}>{text}</span>\n<style is:global>\n  .badge { display: inline-block; padding: 0.25rem 0.5rem; background: #ddd; }\n</style>\n',
  );
  // A required prop with no default and no recipe: the card fills it with sample data.
  write(
    'src/components/Needs.astro',
    '---\ninterface Props {\n  title: string;\n  published: Date;\n}\nconst { title, published } = Astro.props;\n---\n<p class="needs">{title} ({published.getUTCFullYear()})</p>\n',
  );
  // Content collections, as a vet site has them: clinics with opening hours, and vets.
  write(
    'src/content.config.ts',
    'import { defineCollection } from "astro:content";\nimport { glob } from "astro/loaders";\nimport { z } from "astro/zod";\n\nconst clinics = defineCollection({\n  loader: glob({ pattern: "*.md", base: "./src/content/clinics" }),\n  schema: ({ image }) => z.object({ name: z.string(), city: z.string(), photo: image(), hours: z.array(z.object({ day: z.string(), open: z.string(), close: z.string() })) }),\n});\nconst vets = defineCollection({\n  loader: glob({ pattern: "*.md", base: "./src/content/vets" }),\n  schema: z.object({ name: z.string(), role: z.string() }),\n});\n\nexport const collections = { clinics, vets };\n',
  );
  write(
    'src/content/clinics/east-austin.md',
    '---\nname: East Austin Clinic\ncity: Austin\nphoto: ../../assets/images/clinic.jpg\nhours:\n  - { day: Monday, open: "8:00", close: "18:00" }\n  - { day: Tuesday, open: "8:00", close: "18:00" }\n---\nA clinic.\n',
  );
  write(
    'src/content/clinics/north-loop.md',
    '---\nname: North Loop Clinic\ncity: Austin\nphoto: ../../assets/images/clinic.jpg\nhours:\n  - { day: Monday, open: "9:00", close: "17:00" }\n---\nAnother clinic.\n',
  );
  write('src/content/vets/dr-lee.md', '---\nname: Dr. Ana Lee\nrole: Surgeon\n---\n');
  write('src/content/vets/dr-ortiz.md', '---\nname: Dr. Sam Ortiz\nrole: Dentist\n---\n');
  // A raster picture in src/assets (a clinic photo) for the collection and the components to import.
  fs.mkdirSync(path.join(project, 'src/assets/images'), { recursive: true });
  fs.copyFileSync(path.join(SITE, 'public/og-image.jpg'), path.join(project, 'src/assets/images/clinic.jpg'));
  // The vet site's SectionHours: a required clinic, its hours table and its photo through Astro's <Image>. Without a
  // clinic it draws only its heading, which once passed for a picture.
  write(
    'src/components/content/SectionHours.astro',
    '---\nimport type { CollectionEntry } from "astro:content";\nimport { Image } from "astro:assets";\ninterface Props {\n  clinic: CollectionEntry<"clinics">;\n}\nconst { clinic } = Astro.props;\n---\n<section class="section-hours"><h2>Hours</h2>{clinic && (<div><Image class="clinic-photo" src={clinic.data.photo} alt={clinic.data.name} width={320} /><table>{clinic.data.hours.map((hour) => <tr class="hours-row"><td>{hour.day}</td><td>{hour.open}-{hour.close}</td></tr>)}</table></div>)}</section>\n',
  );
  // Pictures from each source a card meets: an imported asset, a file in public/, and Astro's <Image>, lazy as
  // Astro writes them.
  write(
    'src/components/media/PhotoTrio.astro',
    '---\nimport { Image } from "astro:assets";\nimport photo from "@/assets/images/clinic.jpg";\n---\n<div class="photo-trio"><img class="from-asset" src={photo.src} width="200" height="105" loading="lazy" alt="Asset" /><img class="from-public" src="/og-image.jpg" width="200" height="105" loading="lazy" alt="Public" /><Image class="from-image" src={photo} width={200} alt="Image" /></div>\n',
  );
  // Content components: each reads an entry, a list of entries or a list of objects, and throws without one.
  write(
    'src/components/content/CardClinic.astro',
    '---\nimport type { CollectionEntry } from "astro:content";\ninterface Props {\n  clinic: CollectionEntry<"clinics">;\n}\nconst { clinic } = Astro.props;\nconst first = clinic.data.hours[0];\n---\n<article class="card-clinic"><h3>{clinic.data.name}</h3><p>{first.day} {first.open}-{first.close}</p></article>\n',
  );
  write(
    'src/components/content/CardVet.astro',
    '---\nimport type { CollectionEntry } from "astro:content";\ninterface Props {\n  vet: CollectionEntry<"vets">;\n}\nconst { vet } = Astro.props;\n---\n<article class="card-vet"><h3>{vet.data.name}</h3><p>{vet.data.role}</p></article>\n',
  );
  write(
    'src/components/content/HoursList.astro',
    '---\ninterface Hour {\n  day: string;\n  open: string;\n  close: string;\n}\ninterface Props {\n  hours: Hour[];\n}\nconst { hours } = Astro.props;\n---\n<div class="hours-list"><strong>Opens {hours[0].day}</strong><ul>{hours.map((hour) => <li>{hour.day}: {hour.open}-{hour.close}</li>)}</ul></div>\n',
  );
  write(
    'src/components/content/DetailClinicList.astro',
    '---\nimport type { CollectionEntry } from "astro:content";\ninterface Props {\n  clinics: CollectionEntry<"clinics">[];\n}\nconst { clinics } = Astro.props;\n---\n<section class="clinic-list"><p>{clinics[0].data.name} and {clinics.length - 1} more</p><ul>{clinics.map((clinic) => <li>{clinic.data.name}, {clinic.data.city}</li>)}</ul></section>\n',
  );
  write(
    'src/components/content/BookAside.astro',
    '---\nimport type { CollectionEntry } from "astro:content";\ninterface Props {\n  clinic: CollectionEntry<"clinics">;\n  vets: CollectionEntry<"vets">[];\n}\nconst { clinic, vets } = Astro.props;\n---\n<aside class="book-aside"><h4>Book at {clinic.data.name}</h4><p>Open {clinic.data.hours[0].day}, with {vets[0].data.name}</p></aside>\n',
  );
  // The page that uses them, each from a query: no instance holds a literal the card could reuse.
  write(
    'src/pages/clinics.astro',
    '---\nimport { getCollection } from "astro:content";\nimport Layout from "@/layouts/BaseLayout.astro";\nimport CardClinic from "@/components/content/CardClinic.astro";\nimport CardVet from "@/components/content/CardVet.astro";\nimport HoursList from "@/components/content/HoursList.astro";\nimport DetailClinicList from "@/components/content/DetailClinicList.astro";\nimport BookAside from "@/components/content/BookAside.astro";\nimport SectionHours from "@/components/content/SectionHours.astro";\nconst clinics = await getCollection("clinics");\nconst vets = await getCollection("vets");\nconst clinic = clinics[0];\n---\n<Layout>\n  <CardClinic clinic={clinic} />\n  <CardVet vet={vets[0]} />\n  <HoursList hours={clinic.data.hours} />\n  <DetailClinicList clinics={clinics} />\n  <BookAside clinic={clinic} vets={vets} />\n  <SectionHours clinic={clinic} />\n  <SectionHours clinic={clinics[1]} />\n  <SectionHours clinic={clinic} />\n</Layout>\n',
  );
  // A button whose wavy shape comes from its page: the layout defines a clipPath and a layout script puts it on
  // every button (as a Lumos site's GSAP or hover script does). Neither is in the component.
  const layoutFile = path.join(project, 'src/layouts/BaseLayout.astro');
  const layout = fs.readFileSync(layoutFile, 'utf8');
  assert.ok(layout.includes('<body>') && layout.includes('</body>'), 'the fixture layout has a body to add to');
  assert.ok(layout.includes('theme = "inherit"'), 'the fixture layout takes a theme');
  // Every page is dark, as the vet site's are: the page's root then says `color-scheme: dark`.
  fs.writeFileSync(
    layoutFile,
    layout
      .replace('theme = "inherit"', 'theme = "dark"')
      .replace(
        '<body>',
        '<body>\n    <svg width="0" height="0" aria-hidden="true" style="position:absolute"><defs><clipPath id="stacki-wave" clipPathUnits="objectBoundingBox"><path d="M0,0.2 Q0.25,0 0.5,0.2 T1,0.2 L1,0.8 Q0.75,1 0.5,0.8 T0,0.8 Z" /></clipPath></defs></svg>',
      )
      .replace(
        '</body>',
        '  <script>\n      for (const button of document.querySelectorAll<HTMLElement>(".button_wrap")) {\n        button.style.clipPath = "url(#stacki-wave)";\n        button.dataset.wave = "on";\n      }\n    </script>\n  </body>',
      ),
  );
  // A button with a required link its recipe does not give: the recipe still draws, a sample fills the gap.
  write(
    'src/components/CtaButton.astro',
    '---\ninterface Props {\n  href: string;\n}\nconst { href } = Astro.props;\n---\n<a class="cta-button" href={href}><slot /></a>\n',
  );
  // Recipes: the card draws what an insert writes, nested children included.
  write(
    '.stacki/components.json',
    `${JSON.stringify(
      {
        version: 1,
        components: {
          'src/components/Button.astro': { text: 'BUTTON TEXT' },
          'src/components/CtaButton.astro': { text: 'Book a visit' },
          'src/components/wrapper/ButtonWrapper.astro': {
            children: [
              { component: 'src/components/Button.astro' },
              { component: 'src/components/Button.astro', props: { emphasis: 'secondary' }, text: 'Second from recipe' },
            ],
          },
        },
      },
      undefined,
      2,
    )}\n`,
  );
}

// Deleted, not emptied: Electron runs as plain Node when the name is set at all.
function electronEnvironment() {
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  return environment;
}

/** Each card: its label, and what its tile shows (the picture's markup, the reason it has none, or still waiting). */
function readCards(window) {
  return window.evaluate(() =>
    [...document.querySelectorAll('.insert-results .insert-card')].map((card) => {
      const frame = card.querySelector('.insert-snapshot-frame');
      const note = card.querySelector('.insert-surface-note');
      return {
        label: card.querySelector('.insert-item-label')?.textContent ?? '',
        picture: frame === null ? undefined : (frame.getAttribute('srcdoc') ?? ''),
        reason: note === null ? undefined : (card.querySelector('.info-hint-text')?.textContent ?? ''),
      };
    }),
  );
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-palette-snapshots-')));
  const project = path.join(root, 'site');
  writeFixture(project);
  const app = await electron.launch({
    // A mock keychain (never the person's login keychain) and hidden windows; HOME is left as it is.
    args: [
      '-r',
      repoPath('test/helpers/hiddenFlowPreload.js'),
      repoPath('dist/electron/main.js'),
      '--use-mock-keychain',
      `--user-data-dir=${path.join(root, 'user-data')}`,
      project,
    ],
    env: electronEnvironment(),
  });
  // Captured by main (capturePage), which never waits on the page: a window behind others still answers.
  const shot = async (name) => {
    const png = await app.evaluate(async ({ BrowserWindow }) => {
      const target = BrowserWindow.getAllWindows().find((candidate) => candidate.isVisible()) ?? BrowserWindow.getAllWindows()[0];
      return target === undefined ? '' : (await target.capturePage()).toPNG().toString('base64');
    });
    fs.writeFileSync(path.join(SHOTS, name), Buffer.from(png, 'base64'));
    console.log(`shot ${path.join(SHOTS, name)}`);
  };
  const results = {};
  try {
    const window = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1600, 1000));
    await window.frameLocator('.preview-frame-wrap iframe').first().locator('body').waitFor({ timeout: WAIT_MS });
    await window.keyboard.press('Meta+k');
    await window.locator('.insert-palette').waitFor({ timeout: WAIT_MS });
    await window
      .locator('.insert-palette [role="tab"]', { hasText: /^Components$/ })
      .first()
      .click();
    let cards = [];
    for (let poll = 0; poll < POLLS_MAX; poll++) {
      cards = await readCards(window);
      if (cards.length > 0 && cards.every((card) => card.picture !== undefined || card.reason !== undefined)) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    const pictured = cards.filter((card) => card.picture !== undefined);
    results.cards = cards.length;
    results.pictured = pictured.length;
    results.unavailable = cards.filter((card) => card.reason !== undefined).map((card) => `${card.label}: ${card.reason}`);
    await shot('01-components.png');
    // The stage of a card's picture: the component's markup, without the styles the picture carries.
    const picture = (label) => {
      const markup = cards.find((card) => card.label === label)?.picture ?? '';
      const stage = markup.indexOf('<div id="avb-stage"');
      return stage < 0 ? markup.slice(0, 200) : markup.slice(stage);
    };
    const markupOf = (label) => cards.find((card) => card.label === label)?.picture ?? '';
    // Each card of interest, in one line: the attempt that drew it, or why nothing did.
    results.watched = {};
    for (const label of [
      'Button',
      'ButtonWrapper',
      'CtaButton',
      'Badge',
      'Needs',
      'CardClinic',
      'CardVet',
      'HoursList',
      'DetailClinicList',
      'BookAside',
      'SectionHours',
      'PhotoTrio',
    ]) {
      const card = cards.find((candidate) => candidate.label === label);
      const attempt = /data-label="([\w-]+)"/.exec(card?.picture ?? '')?.[1];
      results.watched[label] = card === undefined ? 'missing' : card.picture === undefined ? `no picture: ${card.reason}` : `picture (${attempt ?? '?'})`;
    }
    console.log(JSON.stringify(results.watched, undefined, 2));
    // Every check is made, then the failures are reported together: a run says everything that is wrong at once.
    const failures = [];
    const check = (pattern, label, what) => {
      if (!pattern.test(picture(label))) {
        failures.push(`${label}: ${what} (drew: ${picture(label).slice(0, 400)})`);
      }
    };
    // A recipe is what the card draws: its text, and its nested children with their own props.
    check(/BUTTON TEXT/, 'Button', 'draws its recipe text');
    check(/BUTTON TEXT/, 'ButtonWrapper', 'the nested Button keeps its own recipe');
    check(/Second from recipe/, 'ButtonWrapper', 'the nested child the recipe names');
    check(/button_wrap secondary/, 'ButtonWrapper', "the nested child's recipe props");
    check(/Book a visit/, 'CtaButton', 'a recipe missing a required prop still draws, the gap sampled');
    // The page's shape: the layout script ran on the card's page and the layout's clipPath came with the picture.
    check(/data-wave="on"/, 'Button', "the layout's script ran before the capture");
    check(/clip-path: url\((&quot;|")?#stacki-wave(&quot;|")?\)/, 'Button', "the script's clip path is in the picture");
    if (!/<clipPath id="stacki-wave"/.test(markupOf('Button'))) {
      failures.push("Button: the layout's clipPath definition travels with the picture");
    }
    // No recipe: the component's own defaults.
    check(/class="badge is-main"/, 'Badge', 'the default variant');
    check(/Default badge/, 'Badge', 'the default text');
    // A required prop nothing gives: sample data, drawn without a click (a sample date is a real Date).
    check(/<p class="needs"[^>]*>Needs \(2025\)<\/p>/, 'Needs', 'required props are filled with sample data');
    // Collection entries are the project's own, and lists hold items of their type.
    check(/East Austin Clinic/, 'CardClinic', "a real entry of the project's clinics");
    check(/Dr\. Ana Lee/, 'CardVet', "a real entry of the project's vets");
    check(/Opens [^<]+</, 'HoursList', 'a list of objects built from the item type');
    check(/East Austin Clinic and 1 more/, 'DetailClinicList', 'a list of real entries');
    check(/Book at East Austin Clinic/, 'BookAside', 'an entry and a list of entries');
    check(/Dr\. Ana Lee/, 'BookAside', 'an entry and a list of entries');
    check(/class="hours-row"/, 'SectionHours', "the required clinic is the collection's first: its hours rows");
    check(/class="clinic-photo"/, 'SectionHours', 'and its photo');
    // Every picture in a card's tile has loaded real pixels: an imported asset, a public file, an Astro <Image>, and
    // the clinic photo. A broken image has no natural size. Each card is searched for, so its tile is on screen.
    results.pictures = {};
    for (const label of ['SectionHours', 'PhotoTrio', 'Img']) {
      await window.locator('.insert-search-row input').fill(label);
      await window
        .locator('.insert-results .insert-card .insert-snapshot-frame')
        .first()
        .waitFor({ timeout: WAIT_MS })
        .catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 2500));
      await shot(`04-pictures-${label}.png`);
      results.pictures[label] = await window.evaluate((wanted) => {
        const card = Array.from(document.querySelectorAll('.insert-results .insert-card')).find(
          (candidate) => candidate.querySelector('.insert-item-label')?.textContent === wanted,
        );
        const images = card?.querySelector('.insert-snapshot-frame')?.contentDocument?.querySelectorAll('img') ?? [];
        return Array.from(images).map((image) => ({ name: image.className, width: image.naturalWidth, address: image.getAttribute('src') }));
      }, label);
    }
    await window.locator('.insert-search-row input').fill('');
    for (const label of ['SectionHours', 'PhotoTrio', 'Img']) {
      const images = results.pictures[label] ?? [];
      if (images.length === 0 || images.some((image) => image.width === 0)) {
        failures.push(`${label}: every picture in the tile loads (${JSON.stringify(images)})`);
      }
    }
    if ((results.pictures['PhotoTrio'] ?? []).length !== 3) {
      failures.push('PhotoTrio: the asset, the public file and the <Image> are all in the tile');
    }
    results.failures = failures;

    await window.locator('.insert-search-row input').fill('button');
    await window
      .locator('.insert-results .insert-card .insert-snapshot-frame')
      .nth(1)
      .waitFor({ timeout: WAIT_MS })
      .catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await shot('02-search-button.png');
    // Outside the wave but inside the button's box, the tile shows the card's own background, as the page shows its
    // own there: one pixel just inside the clip's top left corner (the wave starts lower on its left edge), one just
    // outside the clip, compared on the window's own capture.
    const clip = await window.evaluate(() => {
      const card = Array.from(document.querySelectorAll('.insert-results .insert-card')).find(
        (candidate) => candidate.querySelector('.insert-item-label')?.textContent === 'Button',
      );
      const box = card?.querySelector('.insert-snapshot-clip')?.getBoundingClientRect();
      return box === undefined ? undefined : { x: Math.round(box.left), y: Math.round(box.top), width: Math.round(box.width), height: Math.round(box.height) };
    });
    if (clip === undefined) {
      results.failures.push('Button: its tile has a picture to measure');
    } else {
      const pixels = await app.evaluate(async ({ BrowserWindow }, rect) => {
        const target = BrowserWindow.getAllWindows()[0];
        const read = async (x, y) => {
          const image = await target.capturePage({ x, y, width: 1, height: 1 });
          const bitmap = image.toBitmap();
          // BGRA.
          return [bitmap[2], bitmap[1], bitmap[0]];
        };
        return { inside: await read(rect.x + 2, rect.y + 1), outside: await read(rect.x - 6, rect.y + 1) };
      }, clip);
      results.cornerPixels = pixels;
      const distance = pixels.inside.reduce((sum, value, index) => sum + Math.abs(value - pixels.outside[index]), 0);
      if (distance > 12) {
        results.failures.push(`Button: outside the wave the tile is the card's background (${JSON.stringify(pixels)})`);
      }
    }

    // Try with sample data on a card that still has nothing: it draws, or a toast says why.
    await window.locator('.insert-search-row input').fill('');
    const retry = window.locator('.insert-surface-retry').first();
    if ((await retry.count()) > 0) {
      const toastsBefore = await window.locator('.toast-slot').count();
      await retry.click();
      for (let poll = 0; poll < 30; poll++) {
        const toasts = await window.locator('.toast-slot').count();
        const notes = await window.locator('.insert-surface-retry').count();
        if (toasts > toastsBefore || notes < results.unavailable.length) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      results.retryToast = await window
        .locator('.toast-slot')
        .last()
        .innerText()
        .catch(() => '');
      assert.ok(
        results.retryToast.length > 0 || (await window.locator('.insert-surface-retry').count()) < results.unavailable.length,
        'the retry did something',
      );
      await shot('03-retry.png');
    }
    console.log(JSON.stringify(results, undefined, 2));
    assert.deepEqual(results.failures, [], 'every card draws what it should');
  } finally {
    await app.close().catch(() => undefined);
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
