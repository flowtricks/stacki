// The model menu's "More models", grouped by provider. OpenCode reports every model of every provider the person
// connected (850 and more) as one flat list whose values are `provider/model` and whose names are
// `Provider / Model` (flowtricks/stacki#169). Drawn flat, that is a wall of rows each starting with the same
// provider name; grouped under a heading per provider, with the provider cut from each row, it reads like a menu.
//
// The rules, so a reader can check them:
// - A choice's group key is its value up to the first `/`. A value with no `/` has no group key.
// - The groups come in the order their first model came, and each keeps its models in the order sent: nothing is
//   re-sorted, because the agent's order is the only order there is.
// - A list where no value has a `/` (Claude Code, Codex, Gemini) is one group with no heading: unchanged.
// - A group's heading is the provider half of its first ` / ` name, else the key itself. A row's label is the name
//   after its first ` / ` when there is one and it is not empty, else the whole name.
// - The value is never touched: choosing a row still sends the full `provider/model`.
// Pure: values in, values out, one pass over the input (bounded by the person's own catalog, AGENTS.md rule 11).
import { assert } from '../../core/assert';
import type { ChatOption } from './chatModel';

type Choice = ChatOption['choices'][number];

/** One model as a grouped row shows it. */
export interface GroupedModel {
  /** The value the agent named, sent back whole when the row is chosen. */
  readonly value: string;
  /** What the row reads: the model's name without its provider when a heading already says it. */
  readonly label: string;
}

/** A run of models under one provider heading, or the headingless list of an agent that names no providers. */
export interface ModelGroup {
  /** The value's provider part; undefined for values with no `/`. */
  readonly key: string | undefined;
  /** The heading drawn over the group; undefined when the group has none. */
  readonly heading: string | undefined;
  readonly models: readonly GroupedModel[];
}

const PROVIDER_SEPARATOR = '/';
const NAME_SEPARATOR = ' / ';

/** The choices grouped by provider, in first-seen order, each group in the order sent. */
export function groupModelsByProvider(choices: readonly Choice[]): readonly ModelGroup[] {
  const groups = new Map<string | undefined, { heading: string | undefined; models: GroupedModel[] }>();
  for (const choice of choices) {
    const key = providerKey(choice.value);
    let group = groups.get(key);
    if (group === undefined) {
      group = { heading: key === undefined ? undefined : (providerName(choice.name) ?? key), models: [] };
      groups.set(key, group);
    } else if (key !== undefined && group.heading === key) {
      // The first model of the provider had no `Provider / ` name; a later one may name it better than its id.
      group.heading = providerName(choice.name) ?? key;
    }
    group.models.push({ value: choice.value, label: key === undefined ? choice.name : modelName(choice.name) });
  }
  const result = [...groups].map(([key, group]): ModelGroup => ({ key, heading: group.heading, models: group.models }));
  assert(result.reduce((total, group) => total + group.models.length, 0) === choices.length, 'groupModelsByProvider: every model is in exactly one group');
  return result;
}

/** The provider part of a value, or undefined when it names none (no `/`, or nothing before it). */
function providerKey(value: string): string | undefined {
  const at = value.indexOf(PROVIDER_SEPARATOR);
  if (at > 0) {
    return value.slice(0, at);
  }
  return undefined;
}

/** The provider half of a `Provider / Model` name, or undefined when the name has no such half. */
function providerName(name: string): string | undefined {
  const at = name.indexOf(NAME_SEPARATOR);
  if (at > 0) {
    return name.slice(0, at);
  }
  return undefined;
}

/** The model half of a `Provider / Model` name; the whole name when it has no non-empty model half. */
function modelName(name: string): string {
  const at = name.indexOf(NAME_SEPARATOR);
  if (at < 0) {
    return name;
  }
  const rest = name.slice(at + NAME_SEPARATOR.length).trim();
  return rest.length > 0 ? rest : name;
}
