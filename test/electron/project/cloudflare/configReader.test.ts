// Goal: Stacki learns which Worker, account and addresses a cloudflare.config.ts uses without running it, and says it
// cannot tell whenever that is so, because a wrong answer could put a staging publish on production.
// Method: config sources as text, in the shapes Cloudflare's converter writes and people write by hand, then shapes that
// can only be known by running them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { toRecord } from '#dist/shared/core/record.js';
import { readCloudflareConfig } from '#dist/electron/project/cloudflare/configReader.js';

const NOTHING = { routes: [], queues: { consumers: [] }, workflows: [], containers: [], addresses: [] };

function read(source: string): Readonly<Record<string, unknown>> {
  const settings = readCloudflareConfig(source);
  assert.ok(settings.ok, source);
  return settings.value;
}

test('a plain config answers its name, account, domains, routes, queues, workflows and containers', () => {
  const settings = read(`import { bindings, defineConfig, exports, triggers } from "cf/config";
    export default defineConfig({
      accountId: "acc",
      worker: {
        name: "site",
        domains: ["www.example.com", { hostname: "app.example.com", production: true, previews: false }],
        triggers: [triggers.fetch({ pattern: "example.com/blog/*", zone: "example.com" }), triggers.queue({ name: "mail" }),
          triggers.scheduled({ schedule: process.env.CRON }), triggers.email({ addresses: ["hi@example.com"] })],
        env: { TITLE: bindings.text(process.env.TITLE), OTHER: bindings.workflow({ name: "elsewhere", worker: "x", exportName: "X" }) },
        exports: { Flow: exports.workflow({ name: "flow" }), Room: exports.durableObject({ storage: "sqlite" }) },
      },
      containers: [{ name: "box", image: "./Dockerfile" }],
    });`);
  assert.deepEqual(settings, {
    name: 'site',
    account_id: 'acc',
    routes: [{ pattern: 'www.example.com', custom_domain: true }, { pattern: 'app.example.com', custom_domain: true }, { pattern: 'example.com/blog/*' }],
    queues: { consumers: [{ queue: 'mail' }] },
    workflows: [{ name: 'flow' }],
    containers: [{ name: 'box' }],
    addresses: [{ name: JSON.stringify({ addresses: ['hi@example.com'], type: 'email' }) }],
    env: {},
  });
});

for (const [shape, source] of [
  [
    'a switch, as Cloudflare’s converter writes it',
    `export default defineConfig((ctx) => {
       switch (ctx.mode) {
         case "staging": { return { worker: { name: "site-staging", domains: ["staging.example.com"] } }; }
         default: { return { worker: { name: "site", domains: ["example.com"] } }; }
       }
     });`,
  ],
  [
    'an if, with a const and destructuring',
    `const base = { compatibilityDate: "2026-03-01" };
     export default defineConfig(({ mode }) => {
       if (mode === "staging") return { worker: { ...base, name: "site-staging", domains: ["staging.example.com"] } };
       const name = "site";
       return { worker: { ...base, name, domains: ["example.com"] } };
     });`,
  ],
  [
    'conditions inside the Worker’s own function',
    `const config = { worker: ({ mode }) => ({ name: mode === "staging" ? "site-staging" : "site", domains: [mode !== "staging" ? "example.com" : "staging.example.com"] }) };
     export default config satisfies CloudflareConfig;`,
  ],
] as const) {
  test(`each mode is an environment with all of its own settings: ${shape}`, () => {
    assert.deepEqual(read(source), {
      ...NOTHING,
      name: 'site',
      routes: [{ pattern: 'example.com', custom_domain: true }],
      env: { staging: { ...NOTHING, name: 'site-staging', routes: [{ pattern: 'staging.example.com', custom_domain: true }] } },
    });
  });
}

const worker = (name: string): string => `{ worker: { name: "${name}", domains: ["${name}.example.com"] } }`;

for (const [shape, source, modes] of [
  [
    'a chain of ? : that starts with production',
    `export default defineConfig((ctx) => (ctx.mode === 'production' ? ${worker('production')} : ctx.mode === 'staging' ? ${worker('staging')} : ${worker('rest')}));`,
    ['staging'],
  ],
  [
    'an if that returns production first',
    `export default defineConfig(({ mode }) => {
       if (mode === 'production') return ${worker('production')};
       if (mode === 'staging') return ${worker('staging')};
       throw new Error('No settings for this mode');
     });`,
    ['staging'],
  ],
  [
    'a longer chain',
    `export default defineConfig(({ mode }) => {
       if (mode === 'production') return ${worker('production')};
       else if (mode === 'staging') return ${worker('staging')};
       else if (mode === 'qa') return ${worker('qa')};
       return mode === 'demo' ? ${worker('demo')} : ${worker('rest')};
     });`,
    ['demo', 'qa', 'staging'],
  ],
  [
    'a mode told apart only inside another choice',
    `export default defineConfig(({ mode }) => {
       if (mode === 'production') return ${worker('production')};
       const team = mode === 'staging' ? 'one' : 'two';
       if (team === 'one') return mode !== 'never' ? ${worker('staging')} : ${worker('rest')};
       return ${worker('rest')};
     });`,
    ['never', 'staging'],
  ],
  [
    'a mode after a choice that cannot be made without it',
    `export default defineConfig(({ mode }) => {
       if (mode === 'production') return ${worker('production')};
       if (mode === 'staging') return ${worker('staging')};
       if (process.env.CI) { return ${worker('rest')}; }
       if (mode === 'qa') return ${worker('qa')};
     });`,
    'unreadable',
  ],
] as const) {
  test(`every mode is found, whichever comes first: ${shape}`, () => {
    if (modes === 'unreadable') {
      assert.deepEqual(readCloudflareConfig(source), { ok: false, error: 'unreadable' });
      return;
    }
    const settings = read(source);
    assert.equal(settings['name'], 'production');
    const environments = toRecord(settings['env']) ?? {};
    assert.deepEqual(Object.keys(environments).sort(), modes);
    for (const mode of modes) {
      assert.equal(toRecord(environments[mode])?.['name'], mode === 'never' ? 'rest' : mode);
    }
  });
}

test('as many modes as a file names are read', () => {
  const names = Array.from({ length: 60 }, (_, index) => `mode-${String(index)}`);
  const chain = names.map((name) => `mode === '${name}' ? ${worker(name)} : `).join('');
  const settings = read(`export default defineConfig(({ mode }) => mode === 'production' ? ${worker('production')} : ${chain}${worker('rest')});`);
  assert.deepEqual(Object.keys(toRecord(settings['env']) ?? {}).sort(), [...names].sort());
});

for (const [reason, source] of [
  ['nothing is exported', 'const config = { worker: { name: "site" } };'],
  ['the file is not finished', 'export default defineConfig({ worker: '],
  ['the name comes from a variable of the computer', 'export default defineConfig({ worker: { name: process.env.NAME } });'],
  ['the domains come from another file', 'import { domains } from "./domains"; export default defineConfig({ worker: { name: "site", domains } });'],
  ['one domain is computed', 'export default defineConfig({ worker: { name: "site", domains: ["a.example.com", host()] } });'],
  ['a trigger is not one the reader knows', 'export default defineConfig({ worker: { name: "site", triggers: [mail("x")] } });'],
  ['a spread could replace any setting', 'import base from "./base"; export default defineConfig({ worker: { name: "site", ...base } });'],
  [
    'the choice does not depend on the mode',
    'export default defineConfig(() => { if (Date.now() > 5) return { worker: { name: "a" } }; return { worker: { name: "b" } }; });',
  ],
  ['a loop builds it', 'export default defineConfig(() => { for (const x of []) {} return { worker: { name: "a" } }; });'],
  ['a value that can change', 'let name = "site"; name = "other"; export default defineConfig({ worker: { name } });'],
  ['constants that name each other', 'const a = b; const b = a; export default defineConfig({ worker: { name: a } });'],
  ['one mode is unknown', 'export default defineConfig(({ mode }) => ({ worker: { name: mode === "staging" ? pick() : "site" } }));'],
  ['a container’s name is computed', 'export default defineConfig({ worker: { name: "site" }, containers: [{ name: id() }] });'],
] as const) {
  test(`it cannot tell when ${reason}`, () => {
    assert.deepEqual(readCloudflareConfig(source), { ok: false, error: 'unreadable' });
  });
}

test('a file nested deeper than any real one is an answer, not a crash', () => {
  // Past the reader's own depth, and past what TypeScript's parser can take.
  for (const depth of [600, 20_000]) {
    const source = `export default defineConfig({ worker: { name: ${'('.repeat(depth)}"site"${')'.repeat(depth)} } });`;
    assert.deepEqual(readCloudflareConfig(source), { ok: false, error: 'unreadable' }, String(depth));
  }
});
