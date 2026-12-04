// Goal: see the insert palette's component cards draw live in the real app, and keep screenshots for a person. A card
// is the component itself in a frame of the dev server: a recipe in .stacki/components.json draws first (its props and
// nested children), else the first real use, else the component's own defaults; data it needs (collection entries,
// lists, dates, pictures) is the project's own or sample data. The layout's styles, SVG definitions and scripts shape
// it as on the page (a wavy button), hovering it changes its style, a band's colour fills its card, its pictures load,
// and nothing reloads while the palette is open. "Try with sample data" on a card with nothing draws it or says why.
//
// Method: a copy of the Studio fixture's Lumos site (its installed packages cloned beside it, copy-on-write on
// macOS) with a few components and recipes written for the checks, never the owner's projects. The built app
// (`npm run build:electron`, `npx vite build`) is launched by Playwright with its own user data directory, a mock
// keychain and hidden windows (test/helpers/hiddenFlowPreload.js), opened on the fixture, and driven with real keys
// and the mouse; each card is searched for so it is on screen, and its live frame read through Playwright. Card loads
// are counted from main's network log, pixels from the window's own capture. Outside the gate (it starts the dev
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
    '---\ninterface Hour {\n  day: string;\n  open: string;\n  close: string;\n}\ninterface Props {\n  hours?: Hour[];\n}\nconst { hours } = Astro.props;\n---\n{hours && hours.length > 0 && <div class="hours-list"><strong>Opens {hours[0].day}</strong><ul>{hours.map((hour) => <li>{hour.day}: {hour.open}-{hour.close}</li>)}</ul></div>}\n',
  );
  write(
    'src/components/content/DetailClinicList.astro',
    '---\nimport type { CollectionEntry } from "astro:content";\ninterface Props {\n  clinics?: CollectionEntry<"clinics">[];\n}\nconst { clinics = [] } = Astro.props;\n---\n{clinics.length > 0 && <section class="clinic-list"><p>{clinics[0].data.name} and {clinics.length - 1} more</p><ul>{clinics.map((clinic) => <li>{clinic.data.name}, {clinic.data.city}</li>)}</ul></section>}\n',
  );
  write(
    'src/components/content/BookAside.astro',
    '---\nimport type { CollectionEntry } from "astro:content";\ninterface Props {\n  clinic?: CollectionEntry<"clinics">;\n  vets?: CollectionEntry<"vets">[];\n}\nconst { clinic, vets } = Astro.props;\n---\n{clinic && vets && vets.length > 0 && <aside class="book-aside"><h4>Book at {clinic.data.name}</h4><p>Open {clinic.data.hours[0].day}, with {vets[0].data.name}</p></aside>}\n',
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
        // And a hover script that puts a wide note beside the button while the pointer is on it, as a menu or a
        // tooltip does: the page measures a far larger box then, which must not move or rescale the card's button.
        '  <script>\n      for (const button of document.querySelectorAll<HTMLElement>(".button_wrap")) {\n        button.style.clipPath = "url(#stacki-wave)";\n        button.dataset.wave = "on";\n        const note = document.createElement("div");\n        note.className = "button_note";\n        note.style.cssText = "width:900px;height:400px;background:#c33";\n        button.addEventListener("mouseenter", () => button.after(note));\n        button.addEventListener("mouseleave", () => note.remove());\n      }\n    </script>\n  </body>',
      ),
  );
  // A band: a full-width section with its own colour, which the card extends to its edges.
  write(
    'src/components/wrapper/BandSection.astro',
    '---\n---\n<section class="band-section" style="background:#123456;color:#fff;padding:3rem 2rem"><h2>Band</h2></section>\n',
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

/** Each card on show: its label, whether its live frame answered, and the reason it has none. */
function readCards(window) {
  return window.evaluate(() =>
    [...document.querySelectorAll('.insert-results .insert-card')].map((card) => {
      const note = card.querySelector('.insert-surface-note');
      return {
        label: card.querySelector('.insert-item-label')?.textContent ?? '',
        live: card.querySelector('.insert-snapshot[data-live="true"] .insert-live iframe') !== null,
        reason: note === null ? undefined : (card.querySelector('.info-hint-text')?.textContent ?? ''),
      };
    }),
  );
}

/** Searches for one card and waits for it to settle: its live frame answered, or it says why it has nothing. */
async function settleCard(window, label) {
  await window.locator('.insert-search-row input').fill(label);
  for (let poll = 0; poll < POLLS_MAX; poll++) {
    const card = (await readCards(window)).find((candidate) => candidate.label === label);
    if (card !== undefined && (card.live || card.reason !== undefined)) {
      return card;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return undefined;
}

/** What a card's live frame shows: the stage's markup, the whole document, and each picture's natural width. */
async function liveContent(window, label) {
  const card = window.locator('.insert-results .insert-card', { has: window.locator('.insert-item-label', { hasText: new RegExp(`^${label}$`) }) }).first();
  const handle = await card
    .locator('.insert-live iframe')
    .elementHandle({ timeout: 2000 })
    .catch(() => undefined);
  const frame = handle === undefined || handle === null ? undefined : await handle.contentFrame();
  if (frame === undefined || frame === null) {
    return { stage: '', document: '', images: [] };
  }
  return frame.evaluate(() => ({
    stage: document.getElementById('avb-stage')?.outerHTML ?? '',
    document: document.documentElement.outerHTML,
    images: Array.from(document.querySelectorAll('#avb-stage img')).map((image) => ({ name: image.className, width: image.naturalWidth })),
  }));
}

/** One pixel of the window, as the person sees it: [red, green, blue]. */
async function pixel(app, x, y) {
  return app.evaluate(
    async ({ BrowserWindow }, point) => {
      // The retrying capture hiddenFlowPreload.js hands to main: the compositor refuses a copy now and then.
      const image = await globalThis.capturePageRetrying(BrowserWindow.getAllWindows()[0].webContents, { x: point.x, y: point.y, width: 1, height: 1 });
      const bitmap = image.toBitmap();
      // BGRA.
      return [bitmap[2], bitmap[1], bitmap[0]];
    },
    { x, y },
  );
}

const near = (first, second, tolerance) => first.reduce((sum, value, index) => sum + Math.abs(value - second[index]), 0) <= tolerance;

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-palette-snapshots-')));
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
      return target === undefined ? '' : (await globalThis.capturePageRetrying(target.webContents)).toPNG().toString('base64');
    });
    fs.writeFileSync(path.join(SHOTS, name), Buffer.from(png, 'base64'));
    console.log(`shot ${path.join(SHOTS, name)}`);
  };
  const results = {};
  const failures = [];
  try {
    // Every card load is a frame request for the preview route: counted by component, to show none repeats while open.
    await app.evaluate(({ session }) => {
      globalThis.cardLoads = {};
      session.defaultSession.webRequest.onCompleted({ urls: ['http://127.0.0.1/*', 'http://localhost/*'] }, (details) => {
        if (details.resourceType === 'subFrame' && details.url.includes('layout=snapshot')) {
          const component = new URL(details.url).searchParams.get('p') ?? '';
          globalThis.cardLoads[component] = (globalThis.cardLoads[component] ?? 0) + 1;
        }
      });
    });
    const window = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1600, 1000));
    await window.frameLocator('.preview-frame-wrap iframe').first().locator('body').waitFor({ timeout: WAIT_MS });
    await window.keyboard.press('Meta+k');
    await window.locator('.insert-palette').waitFor({ timeout: WAIT_MS });
    await window
      .locator('.insert-palette [role="tab"]', { hasText: /^Components$/ })
      .first()
      .click();
    await new Promise((resolve) => setTimeout(resolve, 4000));
    await shot('01-components.png');

    // Each card of interest, searched for so it is on screen, in one line: the attempt that drew it, or why nothing did.
    const watched = [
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
      'Img',
      'BandSection',
    ];
    results.watched = {};
    const content = {};
    for (const label of watched) {
      const card = await settleCard(window, label);
      content[label] = card?.live === true ? await liveContent(window, label) : { stage: '', document: '', images: [] };
      const attempt = /data-label="([\w-]+)"/.exec(content[label].stage)?.[1];
      results.watched[label] = card === undefined ? 'missing' : card.live ? `live (${attempt ?? '?'})` : `no picture: ${card.reason}`;
    }
    console.log(JSON.stringify(results.watched, undefined, 2));
    // Every check is made, then the failures are reported together: a run says everything that is wrong at once.
    const check = (pattern, label, what) => {
      const stage = content[label]?.stage ?? '';
      if (!pattern.test(stage)) {
        failures.push(`${label}: ${what} (drew: ${stage.slice(0, 400)})`);
      }
    };
    // A recipe is what the card draws: its text, and its nested children with their own props.
    check(/BUTTON TEXT/, 'Button', 'draws its recipe text');
    check(/BUTTON TEXT/, 'ButtonWrapper', 'the nested Button keeps its own recipe');
    check(/Second from recipe/, 'ButtonWrapper', 'the nested child the recipe names');
    check(/button_wrap secondary/, 'ButtonWrapper', "the nested child's recipe props");
    check(/Book a visit/, 'CtaButton', 'a recipe missing a required prop still draws, the gap sampled');
    // The page's shape: the layout script ran in the card and the layout's clipPath is there.
    check(/data-wave="on"/, 'Button', "the layout's script ran");
    check(/clip-path: url\((&quot;|")?#stacki-wave(&quot;|")?\)/, 'Button', "the script's clip path");
    if (!/<clipPath id="stacki-wave"/.test(content['Button']?.document ?? '')) {
      failures.push("Button: the layout's clipPath definition is in the card");
    }
    // No recipe: the component's own defaults.
    check(/class="badge is-main"/, 'Badge', 'the default variant');
    check(/Default badge/, 'Badge', 'the default text');
    // A required prop nothing gives: sample data, drawn without a click (a sample date is a real Date).
    check(/<p class="needs"[^>]*>Needs \(2025\)<\/p>/, 'Needs', 'required props are filled with sample data');
    // Collection entries are the project's own, and lists hold items of their type, optional ones too.
    check(/East Austin Clinic/, 'CardClinic', "a real entry of the project's clinics");
    check(/Dr\. Ana Lee/, 'CardVet', "a real entry of the project's vets");
    check(/Opens [^<]+</, 'HoursList', 'an optional list of hours is filled');
    check(/East Austin Clinic and 1 more/, 'DetailClinicList', 'an optional list of real entries');
    check(/Book at East Austin Clinic/, 'BookAside', 'an optional entry and list of entries');
    check(/Dr\. Ana Lee/, 'BookAside', 'an optional entry and list of entries');
    check(/class="hours-row"/, 'SectionHours', "the required clinic is the collection's first: its hours rows");
    check(/class="clinic-photo"/, 'SectionHours', 'and its photo');
    // Every picture in a card has loaded real pixels: an imported asset, a public file, an Astro <Image>, the clinic
    // photo and a sample picture. A broken image has no natural size.
    for (const label of ['SectionHours', 'PhotoTrio', 'Img']) {
      const images = content[label]?.images ?? [];
      if (images.length === 0 || images.some((image) => image.width === 0)) {
        failures.push(`${label}: every picture in the card loads (${JSON.stringify(images)})`);
      }
    }
    if ((content['PhotoTrio']?.images ?? []).length !== 3) {
      failures.push('PhotoTrio: the asset, the public file and the <Image> are all in the card');
    }

    // A band's colour fills the whole card, edge to edge, not a box on a grey card.
    await settleCard(window, 'BandSection');
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await shot('05-band.png');
    const band = await window.locator('.insert-results .insert-card .insert-surface').first().boundingBox();
    if (band === null) {
      failures.push('BandSection: its card is on screen');
    } else {
      // Inside the highlight ring the first card wears.
      results.bandCorner = await pixel(app, Math.round(band.x) + 14, Math.round(band.y) + 14);
      results.bandPaint = await window.locator('.insert-results .insert-card .insert-snapshot').first().getAttribute('style');
      if (!near(results.bandCorner, [18, 52, 86], 12)) {
        failures.push(`BandSection: the band colour fills the card's corner (${JSON.stringify(results.bandCorner)})`);
      }
    }

    // The Button is live: the pointer on it changes its style, as on the page.
    await settleCard(window, 'Button');
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await shot('02-search-button.png');
    const clipBox = await window.locator('.insert-results .insert-card .insert-snapshot-clip').first().boundingBox();
    const buttonFrame = await (await window.locator('.insert-results .insert-card .insert-live iframe').first().elementHandle())?.contentFrame();
    if (clipBox === null || buttonFrame === undefined || buttonFrame === null) {
      failures.push('Button: its live card is on screen');
    } else {
      const background = () => buttonFrame.evaluate(() => getComputedStyle(document.querySelector('.button_wrap')).backgroundColor);
      await window.mouse.move(clipBox.x - 40, clipBox.y - 40);
      const placement = () =>
        window
          .locator('.insert-results .insert-card')
          .first()
          .evaluate((card) => `${card.querySelector('.insert-live')?.style.transform} ${card.querySelector('.insert-snapshot-clip')?.getAttribute('style')}`);
      results.buttonRest = await background();
      results.placementRest = await placement();
      await window.mouse.move(clipBox.x + clipBox.width / 2, clipBox.y + clipBox.height / 2, { steps: 4 });
      await new Promise((resolve) => setTimeout(resolve, 1200));
      results.buttonHover = await background();
      results.placementHover = await placement();
      if (results.placementHover !== results.placementRest) {
        failures.push(`Button: hovering keeps it in place and at its scale (${results.placementRest} became ${results.placementHover})`);
      }
      await shot('03-button-hover.png');
      if (results.buttonRest === results.buttonHover) {
        failures.push(`Button: hovering the live card changes its background (${results.buttonRest})`);
      }
      await window.mouse.move(clipBox.x - 40, clipBox.y - 40);
      await new Promise((resolve) => setTimeout(resolve, 600));
      // Outside the wave but inside the button's box the card shows its own background, as the page does: one pixel
      // just inside the clip's top left corner (the wave starts lower there), one just outside the clip.
      const inside = await pixel(app, Math.round(clipBox.x) + 2, Math.round(clipBox.y) + 1);
      const outside = await pixel(app, Math.round(clipBox.x) - 6, Math.round(clipBox.y) + 1);
      results.cornerPixels = { inside, outside };
      if (!near(inside, outside, 12)) {
        failures.push(`Button: outside the wave the card is the card's background (${JSON.stringify(results.cornerPixels)})`);
      }
    }

    // While the palette is open nothing reloads: searching, clearing the search and scrolling the whole grid keep every
    // card's frame. The Button's was loaded once.
    await window.locator('.insert-search-row input').fill('');
    for (let step = 0; step < 12; step++) {
      await window.locator('.insert-results').evaluate((list, at) => list.scrollTo({ top: at * 400 }), step);
      await new Promise((resolve) => setTimeout(resolve, 700));
    }
    await window.locator('.insert-results').evaluate((list) => list.scrollTo({ top: 0 }));
    await settleCard(window, 'Button');
    await new Promise((resolve) => setTimeout(resolve, 3000));
    results.loads = await app.evaluate(() => globalThis.cardLoads);
    results.buttonLoads = results.loads['src/components/Button.astro'] ?? 0;
    if (results.buttonLoads !== 1) {
      failures.push(`Button: its card loaded once while the palette was open (${results.buttonLoads})`);
    }
    const repeated = Object.entries(results.loads).filter(([, count]) => count > 1);
    if (repeated.length > 0) {
      failures.push(`no card reloads while the palette is open (${JSON.stringify(repeated)})`);
    }

    // Try with sample data on a card that still has nothing: it draws, or a toast says why.
    await window.locator('.insert-search-row input').fill('Overlay');
    await settleCard(window, 'Overlay');
    const retry = window.locator('.insert-surface-retry').first();
    if ((await retry.count()) > 0) {
      const toastsBefore = await window.locator('.toast-slot').count();
      await retry.click();
      for (let poll = 0; poll < 30; poll++) {
        if ((await window.locator('.toast-slot').count()) > toastsBefore || (await window.locator('.insert-surface-retry').count()) === 0) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      results.retryToast = await window
        .locator('.toast-slot')
        .last()
        .innerText()
        .catch(() => '');
      await shot('04-retry.png');
    }
    results.failures = failures;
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
