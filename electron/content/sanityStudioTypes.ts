// What the site's own Studio calls each of its types, and the icon it gives it, for Desktop's CMS panel. A schema
// built in code (`blocks.map((b) => defineType({ title: b.title, … }))`) says neither in its source, so the schema
// files are run, with the project's Vite, in a process of their own (workers/sanityStudioTypes.mjs), as the content
// config is run to read Astro collections (contentConfig.ts). The process gets no environment of ours and the
// Studio's packages are stand-ins, so nothing signs in or calls Sanity.
//
// Desktop only: Stacki Studio's server never runs a project's code, and keeps the names read from source and content.
// Nothing here fails a read: a schema that cannot be run leaves the types as they were.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assert } from '../../shared/core/assert';
import { record, text } from '../../shared/core/boundary';
import type { RemoteDocument } from '../../shared/properties/cmsRemote';
import { REMOTE_SCHEMA_LIMITS, type RemoteType } from '../../shared/properties/cmsRemoteSchema';
import { contentWorkerPath } from '../lib/runtimePaths';
import type { CmsRemoteService } from './cmsRemoteService';
import { projectSourceFiles } from './sanityStructure';

export interface StudioType {
  readonly title: string | undefined;
  /** The type's icon, as SVG markup. */
  readonly icon: string | undefined;
}

export type StudioTypes = ReadonlyMap<string, StudioType>;

const READ_TIMEOUT_MS = 30_000;
// How long opening a document waits for a first read of the schema; a later one shows what it found.
const DOCUMENT_WAIT_MS = 4_000;
const SENTINEL = '<<<stacki:sanity-types>>>';
const NONE: StudioTypes = new Map();
const STUB_IMPORT =
  /import\s*(?:type\s+)?(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*["'](?:sanity(?:[/-][^"']*)?|@sanity\/[^"']+|styled-components|@portabletext\/[^"']+)["']/g;

interface Read {
  readonly types: StudioTypes;
  /** The files the answer came from, each with when it last changed. */
  readonly stamp: string;
  readonly files: readonly string[];
}

const reads = new Map<string, Promise<Read>>();

/** The project's types as its Studio shows them; read again once a file it came from changes. */
export async function sanityStudioTypes(root: string): Promise<StudioTypes> {
  assert(path.isAbsolute(root), 'A project root is absolute');
  const entries = projectSourceFiles(root, (source) => source.includes('defineType(')).filter((file) => !/\.(test|spec)\.\w+$/.test(file));
  if (entries.length === 0) {
    return NONE;
  }
  const last = reads.get(root);
  if (last !== undefined) {
    const read = await last;
    if (read.stamp === stampOf([...entries, ...read.files])) {
      return read.types;
    }
    // Another caller may have started the next read while this one waited.
    const current = reads.get(root);
    if (current !== undefined && current !== last) {
      return (await current).types;
    }
  }
  const next = readTypes(root, entries);
  reads.set(root, next);
  return (await next).types;
}

function stampOf(files: readonly string[]): string {
  return files
    .map((file) => {
      try {
        return `${file}:${fs.statSync(file).mtimeMs}`;
      } catch {
        return `${file}:gone`;
      }
    })
    .join('\n');
}

async function readTypes(root: string, entries: readonly string[]): Promise<Read> {
  const answer = await runWorker(root, entries);
  if (answer === undefined) {
    // What broke may be in a file this cannot name (a half-saved import), so the next read tries again.
    return { types: NONE, files: [], stamp: '' };
  }
  return { types: answer.types, files: answer.files, stamp: stampOf([...entries, ...answer.files]) };
}

// The names the project imports from the Studio's packages, which their stand-in has to export.
function importedNames(root: string): string[] {
  const names = new Set<string>();
  for (const file of projectSourceFiles(root, (source) => /from\s*["'](sanity|@sanity|styled-components|@portabletext)/.test(source))) {
    let source: string;
    try {
      source = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const match of source.matchAll(STUB_IMPORT)) {
      for (const specifier of (match[1] ?? '').split(',')) {
        const name = specifier.trim().split(/\s+as\s+/)[0] ?? '';
        if (/^[A-Za-z_$][\w$]*$/.test(name)) {
          names.add(name);
        }
      }
    }
  }
  return [...names];
}

type Answer = { readonly types: StudioTypes; readonly files: readonly string[] };

function runWorker(root: string, entries: readonly string[]): Promise<Answer | undefined> {
  const cacheDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-sanity-types-'));
  const job = JSON.stringify({ projectPath: root, entries, names: importedNames(root), cacheDirectory });
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [contentWorkerPath('sanityStudioTypes.mjs'), job], {
      cwd: root,
      // The project's code gets no key or token this process happens to hold.
      env: { PATH: process.env['PATH'], HOME: process.env['HOME'], SystemRoot: process.env['SystemRoot'], ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['ignore', 'pipe', 'ignore'] as const,
    });
    const chunks: string[] = [];
    const timer = setTimeout(() => child.kill('SIGKILL'), READ_TIMEOUT_MS);
    const finish = (answer: Answer | undefined) => {
      clearTimeout(timer);
      fs.rmSync(cacheDirectory, { recursive: true, force: true });
      resolve(answer);
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => chunks.push(String(chunk)));
    child.on('error', () => finish(undefined));
    child.on('close', () => finish(parseAnswer(chunks.join(''))));
  });
}

// The worker's one line, past anything the project printed; undefined when it failed or sent nothing usable.
function parseAnswer(output: string): Answer | undefined {
  const at = output.lastIndexOf(SENTINEL);
  if (at === -1) {
    return undefined;
  }
  try {
    const line = output.slice(at + SENTINEL.length).split('\n')[0] ?? '';
    const parsed: unknown = JSON.parse(line);
    const answer = record(parsed);
    const types = answer['types'];
    const files = answer['files'];
    if (answer['kind'] !== 'read' || !Array.isArray(types) || !Array.isArray(files)) {
      return undefined;
    }
    return { types: new Map(types.map(parseType)), files: files.map(text) };
  } catch {
    return undefined;
  }
}

function parseType(input: unknown): readonly [string, StudioType] {
  if (!Array.isArray(input)) {
    throw new Error('A type is a name and what the Studio says of it.');
  }
  const name: unknown = input[0];
  const said: unknown = input[1];
  const value = record(said);
  const title = value['title'] === undefined ? undefined : text(value['title']).slice(0, REMOTE_SCHEMA_LIMITS.titleCharsMax);
  const icon = value['icon'] === undefined ? undefined : text(value['icon']);
  return [text(name), { title, icon: icon?.startsWith('<svg') ? icon : undefined }];
}

/**
 * Gives each named type in these fields the Studio's title and icon, at any depth. A title the list's own entry
 * states is kept: it is what the Studio shows there.
 */
export function withStudioNames(document: RemoteDocument, types: StudioTypes): RemoteDocument {
  if (types.size === 0) {
    return document;
  }
  const queue: RemoteType[] = document.fields.map((field) => field.type);
  const seen = new Set<RemoteType>();
  // A copy of each type, so a type that holds itself is renamed once and still holds itself.
  const copies = new Map<RemoteType, RemoteType>();
  for (let at = 0; at < queue.length; at++) {
    const type = queue[at];
    assert(type !== undefined, 'A queued type is in bounds');
    if (seen.has(type)) {
      continue;
    }
    seen.add(type);
    copies.set(type, named(type, types));
    if (type.kind === 'array') {
      for (const member of type.of) {
        queue.push(member);
      }
    } else if (type.kind === 'object' || type.kind === 'image') {
      for (const field of type.fields) {
        queue.push(field.type);
      }
    }
  }
  const copy = (type: RemoteType): RemoteType => copies.get(type) ?? type;
  for (const [type, made] of copies) {
    if (made.kind === 'array' && type.kind === 'array') {
      Object.assign(made, { of: type.of.map(copy) });
    } else if ((made.kind === 'object' || made.kind === 'image') && (type.kind === 'object' || type.kind === 'image')) {
      Object.assign(made, { fields: type.fields.map((field) => ({ ...field, type: copy(field.type) })) });
    }
  }
  return { ...document, fields: document.fields.map((field) => ({ ...field, type: copy(field.type) })) };
}

function named(type: RemoteType, types: StudioTypes): RemoteType {
  const said = type.kind === 'object' && type.typeTitle !== undefined ? types.get(type.name) : undefined;
  if (type.kind !== 'object' || said === undefined) {
    return { ...type };
  }
  const typeTitle = type.typeTitle || said.title || '';
  return { ...type, typeTitle, ...(said.icon === undefined ? {} : { typeIcon: said.icon }) };
}

/** A Sanity project's service, its documents' types named as its Studio names them. */
export function withStudioTypes(service: CmsRemoteService, root: string): CmsRemoteService {
  const read = () => sanityStudioTypes(root).catch(() => NONE);
  const soon = () => {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<StudioTypes>((resolve) => (timer = setTimeout(resolve, DOCUMENT_WAIT_MS, NONE)));
    return Promise.race([read(), late]).finally(() => clearTimeout(timer));
  };
  const naming = async (document: Promise<RemoteDocument>) => {
    const [found, types] = await Promise.all([document, soon()]);
    return withStudioNames(found, types);
  };
  return {
    ...service,
    // Opening the collection list starts the read, so it is done before a document is opened.
    collections: () => {
      void read();
      return service.collections();
    },
    document: (id) => naming(service.document(id)),
    template: (collection) => naming(service.template(collection)),
    write: (write) => naming(service.write(write)),
    restore: (id, revision) => naming(service.restore(id, revision)),
    act: async (id, action) => {
      const acted = await service.act(id, action);
      return acted === undefined ? undefined : naming(Promise.resolve(acted));
    },
  };
}
