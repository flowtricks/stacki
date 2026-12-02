// Stands in for `astro/loaders`. A loader is the difference between a
// collection you can edit and one you can only look at, so what matters is
// which one was used and with what arguments — never running it.
//
// glob() and file() come back as tagged descriptions. Anything else the config
// uses is somebody's own loader: it returns an object with a load() function,
// carries no tag, and the collection it belongs to is read-only, because its
// entries are regenerated from an API, a directory scan or a script on the
// next sync.
export const LOADER = Symbol.for('stacki.astro.loader');

const asPath = (value) => {
  if (!value) {
    return undefined;
  }
  if (typeof value === 'string') {
    return value;
  }
  // The base can be a `file:` URL.
  try {
    return value instanceof URL ? value.pathname : String(value);
  } catch {
    return String(value);
  }
};

export function glob(options = {}) {
  return {
    name: 'glob',
    load: () => {},
    [LOADER]: {
      kind: 'glob',
      pattern: options.pattern,
      base: asPath(options.base) || '.',
      // A generateId means the id is not the file path, so renaming the file
      // does not rename the entry (and editing some field might).
      generateId: typeof options.generateId === 'function',
    },
  };
}

export function file(fileName, options = {}) {
  const parser = typeof options?.parser === 'function' ? options.parser : undefined;
  return {
    name: 'file',
    load: () => {},
    [LOADER]: {
      kind: 'file',
      file: asPath(fileName),
      // A parser reshapes the file before Astro ever sees it, so what an entry
      // holds is not what the file holds, and writing back means reversing it.
      parser: parser !== undefined,
      // Stacki's own CSV parser carries a plain `source` descriptor saying how
      // it reads the file (shared/properties/cmsSources/sourceConfig.ts). It is
      // copied as bounded JSON; the app decides whether to believe it.
      parserSource: parser === undefined ? undefined : plainDescriptor(Object.getOwnPropertyDescriptor(parser, 'source')?.value),
    },
    // Kept out of the manifest: introspect.mjs runs it once, over the file, to
    // learn whether it throws and which ids it makes (contentEntries.ts).
    [PARSER]: parser,
  };
}

// Where a file() loader's parser waits for the app's one question about it.
export const PARSER = Symbol.for('stacki.astro.parser');

const DESCRIPTOR_KEYS_MAX = 16;
const DESCRIPTOR_ITEMS_MAX = 8;
const DESCRIPTOR_TEXT_MAX = 2048;

// A loader's descriptor as plain JSON: strings, numbers and booleans, and
// short lists of flat objects of those (a REST source's headers). Anything
// else (a function, a class, a getter that throws) is dropped, never called
// through, so a descriptor cannot make the config reader run code. Two fixed
// levels, written out rather than recursive, so the depth is plain to see.
export function plainDescriptor(value) {
  const top = plainObject(value);
  if (!top) {
    return undefined;
  }
  const out = {};
  for (const [key, item] of ownValues(top)) {
    if (Array.isArray(item)) {
      out[key] = item
        .slice(0, DESCRIPTOR_ITEMS_MAX)
        .map((entry) => flatDescriptor(entry))
        .filter(Boolean);
    } else if (isScalar(item)) {
      out[key] = scalar(item);
    }
  }
  return out;
}

function flatDescriptor(value) {
  const object = plainObject(value);
  if (!object) {
    return undefined;
  }
  const out = {};
  for (const [key, item] of ownValues(object)) {
    if (isScalar(item)) {
      out[key] = scalar(item);
    }
  }
  return out;
}

function plainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null ? value : undefined;
}

// An object's own data values, at most DESCRIPTOR_KEYS_MAX of them; getters are skipped, not run.
function ownValues(object) {
  const pairs = [];
  for (const key of Object.keys(object).slice(0, DESCRIPTOR_KEYS_MAX)) {
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    if (descriptor && 'value' in descriptor) {
      pairs.push([key, descriptor.value]);
    }
  }
  return pairs;
}

const isScalar = (item) => typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean';
const scalar = (item) => (typeof item === 'string' ? item.slice(0, DESCRIPTOR_TEXT_MAX) : item);
