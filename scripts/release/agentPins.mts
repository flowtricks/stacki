#!/usr/bin/env node
// Usage:
//
//   node --experimental-strip-types scripts/release/agentPins.mts
//
// Says when the AI panel's pins trail what is published, so a release does not leave out new models
// by oversight. `npm run release:preflight` runs it. The panel's model list is the person's own
// Claude Code or Codex's, so what goes stale is two things in
// electron/handlers/ai/agentRegistry.ts, and each is compared with its source:
//
//   - an adapter's version, with the newest on npm;
//   - `cliVersionMin`, the oldest CLI that is not offered an update, with the models newer CLIs
//     added: Claude Code's CHANGELOG, and the model list in the newest Codex release.
//
// It only warns: it always ends well, whatever it finds, and without a network it says so in one
// line. Why never a failure: a newer adapter can be worse, and a release must not wait for it.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { assert } from '../policy/assert.mts';
import { systemHttpFetcher, type HttpFetcher } from './releaseCommands.mts';
import { parseJson, readList, readRecord, readString } from './releaseJson.mts';
import { fail, ok, type Result } from './releaseResult.mts';

const REGISTRY_SOURCE = 'electron/handlers/ai/agentRegistry.ts';
const CLAUDE_CHANGELOG_URL = 'https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md';
const CODEX_PACKAGE = '@openai/codex';

/** The families Claude Code names its models by. One missing here is only not warned about. */
const CLAUDE_MODEL = /\b(?:Opus|Sonnet|Haiku|Fable) \d+(?:\.\d+)?\b/g;

export interface AgentPin {
  readonly agent: 'claude' | 'codex';
  readonly packageName: string;
  readonly version: string;
  readonly cliVersionMin: string;
}

/**
 * The pins as agentRegistry.ts writes them. Why its text and not the module: it imports Electron's side of the app,
 * which only runs once built, and a preflight that finds its gate already passed builds none of it.
 */
export function readAgentPins(source: string): readonly AgentPin[] {
  return (['claude', 'codex'] as const).map((agent) => {
    const start = source.indexOf(`agent: '${agent}',\n    packageName:`);
    assert(start >= 0, `agentPins: ${REGISTRY_SOURCE} pins ${agent}`);
    const block = source.slice(start, source.indexOf('\n  },', start));
    const field = (name: string): string => {
      const value = new RegExp(`\\b${name}: '([^']+)'`).exec(block)?.[1];
      assert(value !== undefined, `agentPins: ${REGISTRY_SOURCE} says ${agent}'s ${name}`);
      return value;
    };
    return { agent, packageName: field('packageName'), version: field('version'), cliVersionMin: field('cliVersionMin') };
  });
}

/** Whether `left` is older than `right`, by their X.Y.Z; a prerelease counts as its release. */
export function isOlder(left: string, right: string): boolean {
  const parts = (version: string): readonly number[] => (/^\d+\.\d+\.\d+/.exec(version)?.[0] ?? '0.0.0').split('.').map(Number);
  const mine = parts(left);
  const theirs = parts(right);
  for (let index = 0; index < 3; index += 1) {
    const difference = (mine[index] ?? 0) - (theirs[index] ?? 0);
    if (difference !== 0) {
      return difference < 0;
    }
  }
  return false;
}

/** The models Claude Code's changelog names only in versions after `version`. */
export function claudeModelsAfter(changelog: string, version: string): readonly string[] {
  const newer = new Set<string>();
  const known = new Set<string>();
  for (const section of changelog.split(/^## /m).slice(1)) {
    const models = section.match(CLAUDE_MODEL) ?? [];
    const target = isOlder(version, section) ? newer : known;
    models.forEach((model) => target.add(model));
  }
  return [...newer].filter((model) => !known.has(model));
}

/** The names of the models a Codex release lists, from its models.json. */
export function codexModels(text: string): Result<readonly string[]> {
  const parsed = parseJson(text, 'Codex models.json');
  const record = parsed.ok ? readRecord(parsed.value, 'Codex models.json') : parsed;
  const list = record.ok ? readList(record.value['models'], 'Codex models.json models') : record;
  if (!list.ok) {
    return list;
  }
  const names: string[] = [];
  for (const entry of list.value) {
    const model = readRecord(entry, 'Codex model');
    const name = model.ok ? readString(model.value, 'display_name', 'Codex model') : model;
    if (!model.ok || !name.ok) {
      return name.ok ? fail('json-shape', 'Codex model: expected an object.') : name;
    }
    if (model.value['visibility'] === 'list') {
      names.push(name.value);
    }
  }
  return ok(names);
}

async function body(fetcher: HttpFetcher, url: string): Promise<Result<string>> {
  const answer = await fetcher({ url, method: 'GET', redirect: 'follow' });
  if (!answer.ok) {
    return answer;
  }
  return answer.value.status === 200 ? ok(answer.value.body) : fail('http-status', `${url}: answered ${answer.value.status}`);
}

async function newestOnNpm(fetcher: HttpFetcher, packageName: string): Promise<Result<string>> {
  const text = await body(fetcher, `https://registry.npmjs.org/${packageName}/latest`);
  const parsed = text.ok ? parseJson(text.value, packageName) : text;
  const record = parsed.ok ? readRecord(parsed.value, packageName) : parsed;
  return record.ok ? readString(record.value, 'version', packageName) : record;
}

const codexModelsURL = (version: string): string =>
  `https://raw.githubusercontent.com/openai/codex/rust-v${version}/codex-rs/models-manager/models.json`;

/** The models a CLI newer than the pin's minimum lists and the minimum does not. */
async function missingModels(fetcher: HttpFetcher, pin: AgentPin): Promise<Result<readonly string[]>> {
  if (pin.agent === 'claude') {
    const changelog = await body(fetcher, CLAUDE_CHANGELOG_URL);
    return changelog.ok ? ok(claudeModelsAfter(changelog.value, pin.cliVersionMin)) : changelog;
  }
  const newest = await newestOnNpm(fetcher, CODEX_PACKAGE);
  if (!newest.ok) {
    return newest;
  }
  const texts = await Promise.all([body(fetcher, codexModelsURL(newest.value)), body(fetcher, codexModelsURL(pin.cliVersionMin))]);
  const [now, then] = texts.map((text) => (text.ok ? codexModels(text.value) : text));
  assert(now !== undefined, 'agentPins: the newest list was asked for');
  assert(then !== undefined, 'agentPins: the minimum list was asked for');
  if (!now.ok || !then.ok) {
    return now.ok ? then : now;
  }
  return ok(now.value.filter((name) => !then.value.includes(name)));
}

/** One line per thing that trails, or that could not be checked; empty when every pin is current. */
export async function agentPinWarnings(pins: readonly AgentPin[], fetcher: HttpFetcher): Promise<readonly string[]> {
  const lines = pins.map(async (pin): Promise<readonly string[]> => {
    const [newest, missing] = await Promise.all([newestOnNpm(fetcher, pin.packageName), missingModels(fetcher, pin)]);
    if (!newest.ok || !missing.ok) {
      const reason = newest.ok ? (missing.ok ? '' : missing.error.message) : newest.error.message;
      return [`${pin.agent}: not checked (${reason})`];
    }
    return [
      ...(isOlder(pin.version, newest.value) ? [`${pin.packageName} is pinned at ${pin.version}; npm has ${newest.value}.`] : []),
      ...(missing.value.length > 0
        ? [`${pin.agent}: cliVersionMin ${pin.cliVersionMin} is older than ${missing.value.join(', ')}, so people without them are not offered an update.`]
        : []),
    ];
  });
  return (await Promise.all(lines)).flat();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const warnings = await agentPinWarnings(readAgentPins(readFileSync(REGISTRY_SOURCE, 'utf8')), systemHttpFetcher());
  for (const warning of warnings) {
    console.log(`WARNING (does not block the release): AI panel: ${warning}`);
  }
  if (warnings.length > 0) {
    console.log(`The pins are in ${REGISTRY_SOURCE}; docs/dependencies.md says how an adapter is moved.`);
  } else {
    console.log('preflight: the AI panel’s adapters and minimum versions know the latest models.');
  }
}
