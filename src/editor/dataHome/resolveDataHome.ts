// Where the value a chip names is really kept: the driver over dataHomeLeads.ts.
// It starts at the name in the page's frontmatter (or the loop around the
// field), takes one lead at a time, and reads another file only when a lead
// hands on to an import. The walk follows as many files as the project's own
// imports lead through, of any size: each lead takes a name it has not taken,
// and a name seen twice is a cycle, so the project bounds it. A file is only
// ever reached through the host's reader, after the specifier is
// checked to stay inside the project, and nothing is run.

import { assert } from '../../../shared/core/assert';
import { PLATFORM_LIMITS } from '../../../shared/core/limits';
import { parseFrontmatter, parseModule } from '../loopSyntax';
import { leadOfFunction, leadOfImport, leadOfName, type Lead, type LeadScope } from './dataHomeLeads';
import { isProjectFile, specifierKind } from './dataHomePaths';
import type { DataHome, DataHomeInput, DataHomeReason, DataHomeRemoteKind, ModuleReader } from './dataHomeTypes';

const REMOTE_KINDS: ReadonlySet<string> = new Set<DataHomeRemoteKind>(['sheet-link', 'rest-api', 'rss-feed']);

interface Place {
  readonly file: string;
  readonly scope: LeadScope;
  /** Whether this is the page itself, where a literal is a frontmatter variable rather than a data module's export. */
  readonly page: boolean;
}

/** Where `input.name` is kept, read through `reader` without running anything. */
export async function resolveDataHome(input: DataHomeInput, reader: ModuleReader): Promise<DataHome> {
  assert(input.name.length > 0, 'resolveDataHome: a name to resolve');
  assert(isProjectFile(input.file), 'resolveDataHome: the page is a project-relative file');
  const frontmatter = parseFrontmatter(input.frontmatter);
  const scope: LeadScope = {
    module: parseModule(input.frontmatter),
    bound: frontmatter.bound,
    loops: input.loops,
    readsProps: input.frontmatter.includes('Astro.props'),
  };
  let place: Place = { file: input.file, scope, page: true };
  let lead: Lead = leadOfName(scope, input.name);
  const seen = new Set<string>([`${input.file}#${input.name}`]);
  // `seen` ends every cycle, so this count is never reached.
  for (let step = 0; step < PLATFORM_LIMITS.arrayLengthMax; step++) {
    switch (lead.kind) {
      case 'literal':
        return place.page
          ? { kind: 'frontmatter-variable', name: lead.name, file: place.file, reason: 'literal' }
          : { kind: 'data-file', file: place.file, exportName: lead.name, reason: 'data-module-literal' };
      case 'collection':
        return collectionHome(input, lead.collection, place.file);
      case 'groq':
        return cmsHome(input, 'sanity', lead.type, place.file, 'groq-query');
      case 'payload':
        return cmsHome(input, 'payload', lead.collection, place.file, 'payload-find');
      case 'data-import':
        return dataImportHome(reader, place.file, lead.spec);
      case 'code':
        return { kind: 'code-only', file: place.file, reason: lead.reason };
      case 'local':
      case 'local-function': {
        const key = `${place.file}#${lead.name}`;
        if (seen.has(key)) {
          return { kind: 'code-only', file: place.file, reason: 'cycle' };
        }
        seen.add(key);
        lead = lead.kind === 'local' ? leadOfName(place.scope, lead.name) : leadOfFunction(place.scope.module, place.file, lead.name);
        break;
      }
      case 'import-value':
      case 'import-call': {
        const next = await followImport(reader, place.file, lead);
        if (next.kind === 'stop') {
          return { kind: 'code-only', file: place.file, reason: next.reason };
        }
        const key = `${next.place.file}#${lead.exported}`;
        if (seen.has(key)) {
          return { kind: 'code-only', file: next.place.file, reason: 'cycle' };
        }
        seen.add(key);
        place = next.place;
        lead = exportedLead(place, lead.exported, lead.kind);
        break;
      }
      default: {
        const exhaustive: never = lead;
        return exhaustive;
      }
    }
  }
  return { kind: 'code-only', file: place.file, reason: 'cycle' };
}

// What an export of a module is: a function to trace, or a value to read like any other name.
function exportedLead(place: Place, exported: string, use: 'import-value' | 'import-call'): Lead {
  const name = exported === 'default' ? defaultExportName(place.scope) : exported;
  if (name === undefined) {
    return { kind: 'code', reason: 'unknown-call' };
  }
  if (place.scope.module.functions.has(name)) {
    return leadOfFunction(place.scope.module, place.file, name);
  }
  // A re-export (`export { getServices } from './content'`) is an import of the same name.
  const imported = place.scope.module.imports.find((entry) => entry.name === name);
  if (imported !== undefined) {
    return leadOfImport(imported.path, imported.imported, use === 'import-call' ? 'call' : 'value');
  }
  return place.scope.module.declarations.has(name)
    ? leadOfName(place.scope, name)
    : { kind: 'code', reason: use === 'import-call' ? 'unknown-call' : 'not-declared' };
}

function defaultExportName(scope: LeadScope): string | undefined {
  const match = /export\s+default\s+(?:async\s+)?(?:function\s+)?([A-Za-z_$][\w$]*)/.exec(scope.module.source);
  return match?.[1];
}

type Followed = { readonly kind: 'place'; readonly place: Place } | { readonly kind: 'stop'; readonly reason: DataHomeReason };

// One hop: checked, read, parsed.
async function followImport(reader: ModuleReader, fromFile: string, lead: { readonly spec: string }): Promise<Followed> {
  const kind = specifierKind(fromFile, lead.spec);
  if (kind !== 'project') {
    return { kind: 'stop', reason: kind === 'package' ? 'package' : 'outside-project' };
  }
  const read = await reader.read(fromFile, lead.spec).catch(() => ({ kind: 'refused' as const }));
  switch (read.kind) {
    case 'missing':
      return { kind: 'stop', reason: 'not-found' };
    case 'too-large':
      return { kind: 'stop', reason: 'too-large' };
    case 'refused':
      return { kind: 'stop', reason: 'outside-project' };
    case 'read':
      break;
    default: {
      const exhaustive: never = read;
      return exhaustive;
    }
  }
  if (!isProjectFile(read.file)) {
    return { kind: 'stop', reason: 'outside-project' };
  }
  const module = parseModule(read.text);
  const scope: LeadScope = { module, bound: new Set(module.declarations.keys()), loops: [], readsProps: false };
  return { kind: 'place', place: { file: read.file, scope, page: false } };
}

function collectionHome(input: DataHomeInput, collection: string, file: string): DataHome {
  if (input.collections.kind === 'unknown') {
    return { kind: 'content-collection', collection, file, reason: 'get-collection' };
  }
  const known = input.collections.list.find((entry) => entry.name === collection);
  if (known === undefined) {
    return { kind: 'code-only', file, reason: 'unknown-collection' };
  }
  const sourceKind = known.sourceKind;
  if (sourceKind !== undefined && isRemoteKind(sourceKind)) {
    return { kind: 'remote-source', collection, sourceKind, file, reason: 'get-collection' };
  }
  return { kind: 'content-collection', collection, file, reason: 'get-collection' };
}

function isRemoteKind(kind: string): kind is DataHomeRemoteKind {
  return REMOTE_KINDS.has(kind);
}

function cmsHome(input: DataHomeInput, system: 'sanity' | 'payload', collection: string, file: string, reason: DataHomeReason): DataHome {
  const connection = input.connections.find((entry) => entry.kind === system);
  if (connection === undefined) {
    return { kind: 'code-only', file, reason: 'cms-not-connected' };
  }
  return { kind: 'cms', system, connectionId: connection.id, collection, file, reason };
}

async function dataImportHome(reader: ModuleReader, fromFile: string, spec: string): Promise<DataHome> {
  if (specifierKind(fromFile, spec) !== 'project') {
    return { kind: 'code-only', file: fromFile, reason: 'outside-project' };
  }
  const located = await reader.locate(fromFile, spec).catch(() => ({ kind: 'refused' as const }));
  if (located.kind === 'found' && isProjectFile(located.file)) {
    return { kind: 'data-file', file: located.file, exportName: undefined, reason: 'data-import' };
  }
  return { kind: 'code-only', file: fromFile, reason: located.kind === 'missing' ? 'not-found' : 'outside-project' };
}
