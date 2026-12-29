// Runs a project's Sanity schema files to learn what its Studio calls each type and which icon it gives it, in a
// process of its own (sanityStudioTypes.ts). Reading the source is not enough for a schema built in code
// (`blocks.map((b) => defineType({ title: b.title, … }))`): only running it says what `b.title` is.
//
// The files are loaded with the project's own Vite, so `import.meta.glob`, TypeScript and JSX work as they do in its
// Studio. The project's Vite config and .env files are not loaded. The Studio's own packages are replaced by
// stand-ins: `defineType` records what it is given and everything else does nothing, so no Studio, client or
// network code starts. React and the project's icons are real, because an icon is drawn to SVG here.
//
// The job comes as JSON in argv[2]: `{ projectPath, entries, names, cacheDirectory }`. The answer is one line on stdout
// after SENTINEL: `{ kind: 'read', types: [[name, { title?, icon? }]], files }` or `{ kind: 'failed', message }`.
import { pathToFileURL } from 'node:url';
import { packageFolderThrough, requireFrom } from './projectPackages.mjs';

const SENTINEL = '<<<stacki:sanity-types>>>';
const STUB = '\0stacki-sanity-stub';
// The Studio and what only draws it. `@sanity/icons` is left real: its icons are what a schema names.
const STUBBED = /^(sanity($|\/|-plugin-)|@sanity\/(?!icons($|\/))|styled-components($|\/)|@portabletext\/)/;

const say = (answer) => process.stdout.write(`${SENTINEL}${JSON.stringify(answer)}\n`);

// Stands in for anything the Studio's packages export: callable, constructible, and every property is itself.
function stubSource(names) {
  const own = new Set(['defineType', 'defineField', 'defineArrayMember', 'default']);
  return [
    'const any = new Proxy(function () {}, {',
    "  get: (target, key) => (key === Symbol.toPrimitive ? () => '' : key === 'then' ? undefined : key === 'prototype' ? target.prototype : any),",
    '  apply: () => any,',
    '  construct: () => any,',
    '});',
    'export const defineType = (type) => { globalThis.__stackiSanityTypes.push(type); return type; };',
    'export const defineField = (field) => field;',
    'export const defineArrayMember = (member) => member;',
    'export default any;',
    ...names.filter((name) => !own.has(name)).map((name) => `export const ${name} = any;`),
  ].join('\n');
}

// Every type defined, then every named object written inline in one of their fields or lists. A type's own
// definition wins over an inline object that shares its name.
function describedTypes(defined, draw) {
  const types = new Map();
  const queue = [...defined];
  const seen = new Set();
  // Each object is visited once, so the schema's own size bounds the walk.
  for (let at = 0; at < queue.length; at++) {
    const type = queue[at];
    if (typeof type !== 'object' || !type || seen.has(type)) {
      continue;
    }
    seen.add(type);
    const inline = at >= defined.length;
    if (typeof type.name === 'string' && (!inline || type.type === 'object') && !types.has(type.name)) {
      const title = typeof type.title === 'string' && type.title !== '' ? type.title : undefined;
      const icon = draw(type.icon);
      if (title !== undefined || icon !== undefined) {
        types.set(type.name, { title, icon });
      }
    }
    for (const list of [type.fields, type.of]) {
      if (Array.isArray(list)) {
        for (const child of list) {
          queue.push(child);
        }
      }
    }
  }
  return [...types];
}

// An icon component (or element) as the SVG it draws; one that draws no SVG, or needs the Studio around it, has none.
function drawer(React, server) {
  return (icon) => {
    if ((icon ?? undefined) === undefined) {
      return undefined;
    }
    try {
      const element = React.isValidElement(icon) ? icon : React.createElement(icon);
      const svg = /<svg[\s\S]*<\/svg>/.exec(server.renderToStaticMarkup(element))?.[0];
      if (svg === undefined) {
        return undefined;
      }
      // An SVG used as an image needs its namespace, which React leaves out.
      return /^<svg[^>]*\sxmlns=/.test(svg) ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    } catch {
      return undefined;
    }
  };
}

// Which packages bring Vite and React to a project that does not name them itself: pnpm and Bun's isolated linker
// leave both out of reach from the project then. The project itself is asked first.
const VITE_OWNERS = [[], ['astro'], ['sanity']];
const REACT_OWNERS = [[], ['@sanity/astro'], ['sanity'], ['@sanity/icons'], ['@astrojs/react']];

// A `require` of the first owner that finds every one of `specs`, so React and its renderer are one copy.
function requireThatFinds(projectPath, owners, specs) {
  for (const names of owners) {
    const folder = packageFolderThrough(projectPath, names);
    if (folder !== undefined) {
      const ownerRequire = requireFrom(folder);
      try {
        for (const spec of specs) {
          ownerRequire.resolve(spec);
        }
        return ownerRequire;
      } catch {
        // Not installed for this owner: the next is asked.
      }
    }
  }
  throw new Error(`${specs.join(' and ')} cannot be found from this project`);
}

async function run(job) {
  const viteEntry = requireThatFinds(job.projectPath, VITE_OWNERS, ['vite']).resolve('vite');
  const vite = await import(pathToFileURL(viteEntry).href);
  const reactRequire = requireThatFinds(job.projectPath, REACT_OWNERS, ['react', 'react-dom/server']);
  const React = reactRequire('react');
  const reactServer = reactRequire('react-dom/server');
  globalThis.__stackiSanityTypes = [];
  const jsx = Number.parseInt(vite.version, 10) >= 8 ? { oxc: { jsx: { runtime: 'automatic' } } } : { esbuild: { jsx: 'automatic' } };
  const server = await vite.createServer({
    root: job.projectPath,
    configFile: false,
    envFile: false,
    cacheDir: job.cacheDirectory,
    logLevel: 'silent',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: { ignored: ['**'] }, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
    define: { __SANITY_PROJECT_ID__: '""', __SANITY_DATASET__: '""' },
    ...jsx,
    // Packages Vite would hand to Node unseen: the stand-ins must be asked first.
    ssr: { noExternal: [STUBBED] },
    plugins: [
      {
        name: 'stacki-sanity-stubs',
        enforce: 'pre',
        resolveId: (id) => (STUBBED.test(id) ? STUB : undefined),
        load: (id) => (id === STUB ? stubSource(job.names) : undefined),
      },
    ],
  });
  try {
    let failure;
    // One file that cannot run here (it needs a browser) does not lose the types of the rest.
    for (const entry of job.entries) {
      try {
        await server.ssrLoadModule(entry);
      } catch (error) {
        failure = String(error?.message ?? error);
      }
    }
    const types = describedTypes(globalThis.__stackiSanityTypes, drawer(React, reactServer));
    if (types.length === 0 && failure !== undefined) {
      return { kind: 'failed', message: failure };
    }
    const files = [...server.moduleGraph.idToModuleMap.values()].map((module) => module.file).filter((file) => typeof file === 'string');
    return { kind: 'read', types, files: [...new Set(files)].filter((file) => !file.includes('node_modules') && !file.startsWith('\0')) };
  } finally {
    await server.close();
  }
}

run(JSON.parse(process.argv[2]))
  .catch((error) => ({ kind: 'failed', message: String(error?.message ?? error) }))
  .then((answer) => {
    say(answer);
    // Something the project imported may keep the process alive.
    process.stdout.write('', () => process.exit(0));
  });
