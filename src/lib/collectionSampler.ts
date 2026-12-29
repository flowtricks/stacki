// The entries the binding picker reads a collection's fields from, kept in step with the collection.
//
// Why a coordinator: an entry was asked for once and its answer kept until the project closed, so a field added to a
// collection showed only after a reload. An entry shown is now asked for again whenever the content changes. Three
// things make that safe:
//   - What is on screen stays until its replacement arrives; a read that fails replaces nothing.
//   - One question per entry is out at a time. A change that arrives meanwhile asks once more when it ends, and the
//     answer from before the change is dropped, so an old answer never lands over a newer one and a burst of saves
//     costs at most two reads per entry.
//   - Only what the open file reads and what the picker shows is asked for again. The rest is let go, and asked for
//     when it is next wanted.
//
// Desktop asks its dev server (src/app/state/collectionSamples.ts), Studio its project files
// (src/app/state/projectSources.ts); each gives its own `read`.
import { assert } from '../../shared/core/assert';
import type { Data } from '../../shared/core/boundary';
import { createCoalescedRun, type CoalescedRun } from './coalescedRun';

export interface SampleQuestion {
  /** What the answer is filed under (src/editor/dataSample.ts sampleKey, entrySampleKey). */
  readonly key: string;
  readonly name: string;
  readonly id?: string | undefined;
  readonly index?: number | undefined;
}

export type SampleAnswer = { readonly kind: 'entry'; readonly entry: Data } | { readonly kind: 'empty' } | { readonly kind: 'failed' };
export type SampleReader = (question: SampleQuestion) => Promise<SampleAnswer>;
export type Samples = Readonly<Record<string, Data>>;

/** A collection the project has; without a count, how many entries it holds is not known. */
export interface ListedCollection {
  readonly name: string;
  readonly count?: number;
}

export interface CollectionSampler {
  /** Where questions go from now on, or undefined while nobody can answer. Everything shown is asked of a new one. */
  readonly connect: (read: SampleReader | undefined) => void;
  /** The entries the open file reads: those not asked for yet are. */
  readonly inScope: (questions: readonly SampleQuestion[]) => void;
  /** An entry the picker opened: asked for, unless it was read or its question is out. */
  readonly request: (question: SampleQuestion) => void;
  /** The content changed: every entry shown is read again. */
  readonly contentChanged: () => void;
  /** The project's collections as they are now: what a removed or emptied one held is let go. */
  readonly listed: (collections: readonly ListedCollection[]) => void;
  /** Another project: nothing asked or shown before belongs to it. */
  readonly reset: () => void;
}

interface Asked {
  readonly question: SampleQuestion;
  readonly read: CoalescedRun<void>;
}

export function createCollectionSampler(show: (update: (shown: Samples) => Samples) => void): CollectionSampler {
  // The state, owned here. It holds a question per entry that was wanted, so it is as large as what was browsed.
  const asked = new Map<string, Asked>();
  const answers = new Map<string, SampleAnswer['kind']>();
  // The entries the picker shows, and those the open file reads: what is asked for again when the content changes.
  const picked = new Set<string>();
  let scope: ReadonlySet<string> = new Set();
  let known: ReadonlyMap<string, number | undefined> | undefined = undefined;
  let reader: SampleReader | undefined = undefined;

  const drop = (key: string): void => show((shown) => (key in shown ? withoutKey(shown, key) : shown));

  const settle = ({ key, name }: SampleQuestion, answer: SampleAnswer): void => {
    answers.set(key, answer.kind);
    if (answer.kind === 'entry') {
      // The same entry again keeps the samples' identity, so a change elsewhere in the content redraws no panel.
      show((shown) => (JSON.stringify(shown[key]) === JSON.stringify(answer.entry) ? shown : { ...shown, [key]: answer.entry }));
    } else if (answer.kind === 'empty') {
      // Only a collection known to hold nothing is emptied. One being loaded again reads as empty for a moment too,
      // and its fields would leave the picker and come back.
      if (known?.get(name) === 0) {
        drop(key);
      }
    }
  };

  const createAsked = (question: SampleQuestion): Asked => {
    const read = createCoalescedRun(async () => {
      if (reader === undefined) {
        return; // Asked on connecting.
      }
      const answer = await reader(question).catch((): SampleAnswer => ({ kind: 'failed' }));
      // Let go meanwhile: another project, or a collection that is gone.
      const held = asked.get(question.key) === entry;
      // A change came after this was asked: the run waiting behind it has the answer.
      if (held && !read.superseded()) {
        settle(question, answer);
      }
    });
    const entry: Asked = { question, read };
    return entry;
  };

  const ask = (entry: Asked): void => {
    if (reader !== undefined) {
      answers.delete(entry.question.key);
      void entry.read.requestNow();
    }
  };

  const want = (question: SampleQuestion): void => {
    assert(question.key.length > 0, 'A sample is filed under a key');
    const entry = createAsked(question);
    asked.set(question.key, entry);
    ask(entry);
  };

  // The picker shows one entry of a collection at a time, so the one it stepped away from is no longer its.
  const pick = ({ key, name, index }: SampleQuestion): void => {
    if (index !== undefined) {
      for (const held of [...picked]) {
        const other = asked.get(held)?.question;
        if (other?.name === name && other.index !== undefined) {
          picked.delete(held);
        }
      }
    }
    picked.add(key);
  };

  const forget = (key: string): void => {
    asked.delete(key);
    answers.delete(key);
    picked.delete(key);
    drop(key);
  };

  const contentChanged = (): void => {
    for (const [key, entry] of [...asked]) {
      if (picked.has(key) || scope.has(key)) {
        ask(entry);
      } else {
        forget(key);
      }
    }
  };

  return {
    connect: (read) => {
      reader = read;
      contentChanged();
    },
    inScope: (questions) => {
      scope = new Set(questions.map((question) => question.key));
      for (const question of questions) {
        if (!asked.has(question.key)) {
          want(question);
        }
      }
    },
    request: (question) => {
      pick(question);
      const entry = asked.get(question.key);
      if (entry === undefined) {
        want(question);
        return;
      }
      // An entry that was not there, or could not be read, is worth asking for again when its row is opened again.
      const answer = answers.get(question.key);
      if (answer === 'empty' || answer === 'failed') {
        ask(entry);
      }
    },
    contentChanged,
    listed: (collections) => {
      const before = known;
      known = new Map(collections.map((collection) => [collection.name, collection.count]));
      for (const [key, { question }] of [...asked]) {
        // Only one listed before and not now was removed: Astro also reads collections no list of ours names.
        if (before?.has(question.name) === true && !known.has(question.name)) {
          if (scope.has(key)) {
            drop(key); // The file still reads it, so it is asked for again when the content changes.
          } else {
            forget(key);
          }
        } else if (answers.get(key) === 'empty' && known.get(question.name) === 0) {
          drop(key);
        }
      }
    },
    reset: () => {
      asked.clear();
      answers.clear();
      picked.clear();
      scope = new Set();
      known = undefined;
      show(() => ({}));
    },
  };
}

function withoutKey(shown: Samples, key: string): Samples {
  return Object.fromEntries(Object.entries(shown).filter(([held]) => held !== key));
}
