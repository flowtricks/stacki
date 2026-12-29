// Canvas previews of rules the save has yet to create: the panel's half of liveRuleCreation.ts.
//
// A drag on an element with no rule of its own (a class nothing styles, the first `<style>` of a page,
// a breakpoint's first rule, one member of a grouped rule) has nothing on the page to change, so the
// canvas waited for the release and the render behind it. This says where the save will put the rule;
// the frame puts one there now. It goes over the same channel as every other rule preview
// (liveRuleEdits.ts), under the same key the later edits of that rule use, so whichever is newest is
// the one the canvas shows.

import { assert } from '../../../../shared/core/assert';
import type { LiveRuleCreation } from '../../../../shared/properties/liveRuleCreation';
import { liveRuleKey, parseLiveRuleTarget, type LiveRuleEdit, type LiveRuleTarget } from '../../../../shared/properties/liveRules';
import { wrapperContainer } from './css';
import { getHost, walkNodes } from './host';
import { liveRules, sourceFileOf, type LiveRulePreview } from './liveRuleEdits';
import { newRuleWrappers } from './newStyleTagSettings';
import { isGlobalRegion } from './projectResources';
import { groupMemberToSplit } from './resolved';
import type { ParsedRule, StyleRegion } from './styleTypes';
import type { EmbedDocument } from './webflow';

/** A rule the save will create: its declaration's target (less the property) and its place. */
export interface NewRulePlace {
  readonly rule: Omit<LiveRuleTarget, 'property'>;
  readonly create: LiveRuleCreation;
}

/** Where a new rule of the panel's goes (embed/useEditorResolution.ts), as far as the canvas needs it. */
export interface NewRuleInput {
  readonly embedDocument: EmbedDocument;
  readonly region: StyleRegion;
  readonly selector: string;
  /** The at-rules of the context, joined as contextKeyOf joins them; undefined for Base. */
  readonly embedContext: string | undefined;
  /** A breakpoint with no query of its own yet: the parameters of the `@media` the save writes. */
  readonly bpMedia: string | undefined;
  readonly subject: LiveRuleCreation['subject'];
}

/** The place of a new rule; undefined where the canvas cannot be told (no path on the canvas, a file outside the project). */
export function newRulePlace(input: NewRuleInput): NewRulePlace | undefined {
  const { embedDocument, region } = input;
  const context = contextOf(input);
  const path = selectedPath();
  const source = sourceFileOf(embedDocument.source, getHost().projectPath);
  if (path === undefined || source === undefined) {
    return undefined;
  }
  return {
    rule: { source, context, selector: input.selector },
    create: { block: blockOf(embedDocument, region), compiled: compiledOf(embedDocument, region), subject: input.subject, path },
  };
}

/** The place of the rule an edit splits `active` out of `rule` into; undefined when it splits nothing, or `rule` is nested in another. */
export function splitRulePlace(embedDocument: EmbedDocument, rule: ParsedRule, active: string): NewRulePlace | undefined {
  const index = groupMemberToSplit(rule, active);
  if (index === undefined) {
    return undefined;
  }
  if (rule.written !== undefined && rule.written.parents.length > 0) {
    return undefined;
  }
  const selector = rule.node.selectors[index];
  assert(selector !== undefined, 'splitRulePlace: the member is one of the written ones');
  const region = embedDocument.regions[rule.regionIndex];
  const path = selectedPath();
  const source = sourceFileOf(embedDocument.source, getHost().projectPath);
  if (region === undefined || path === undefined || source === undefined) {
    return undefined;
  }
  return {
    rule: { source, context: rule.atContext, selector },
    create: { block: blockOf(embedDocument, region), compiled: compiledOf(embedDocument, region), subject: 'selector', path, after: rule.selectorText },
  };
}

function selectedPath(): string | undefined {
  const host = getHost();
  return host.selectedId === undefined ? undefined : host.pathOf?.(host.selectedId);
}

// The at-rules createRuleForWrite (embed/editorModel.ts) puts the rule in, outermost first.
function contextOf({ embedDocument, region, embedContext, bpMedia }: NewRuleInput): readonly string[] {
  if (bpMedia !== undefined) {
    return [`@media ${bpMedia}`];
  }
  if (embedContext !== undefined && embedContext !== '') {
    return embedContext.split(' › ');
  }
  const wrappers = newRuleWrappers(embedDocument.source, embedDocument.code);
  if (region.root === undefined || wrapperContainer(region.root, wrappers) === undefined) {
    return [];
  }
  return wrappers.map((wrapper) => `@${wrapper.name} ${wrapper.params}`.trim());
}

// Which of its file's compiled `<style>` blocks a region is.
function blockOf(embedDocument: EmbedDocument, region: StyleRegion): LiveRuleCreation['block'] {
  const { origin } = embedDocument.source;
  if (origin.kind !== 'node') {
    return Math.max(0, embedDocument.regions.indexOf(region));
  }
  let index = 0;
  let found: number | undefined = undefined;
  walkNodes(getHost().nodes, (node) => {
    if (node.kind !== 'raw' || node.name !== 'style') {
      return;
    }
    if (node.id === origin.nodeId) {
      found = index;
    }
    index += node.props?.['is:inline'] === undefined ? 1 : 0; // Astro leaves an inline block in the page and does not number it.
  });
  return found ?? 'new';
}

function compiledOf(embedDocument: EmbedDocument, region: StyleRegion): LiveRuleCreation['compiled'] {
  const { origin, label, styleTag } = embedDocument.source;
  if (origin.kind === 'file') {
    return 'global';
  }
  if (origin.kind === 'astro') {
    return isGlobalRegion(region) ? 'global' : 'scoped';
  }
  // The open file's tag says its scope; one not made yet is labelled with the tag it will be.
  const global = styleTag === undefined ? /\bis:(?:global|inline)\b/.test(label) : styleTag.scope === 'global';
  return global ? 'global' : 'scoped';
}

interface Held {
  readonly property: string;
  /** `live`: an edit under the finger. `waiting`: committed, and queued behind the page's first tag (firstTagLane.ts). */
  readonly phase: 'live' | 'waiting';
  readonly preview: LiveRulePreview;
}

export interface NewRuleWrite {
  readonly prop: string;
  readonly value: string;
  readonly important: boolean;
}

/** The new-rule previews no save answers for yet. One entry per declaration being edited, dropped or committed with it. */
export function createNewRulePreviews(rules: Pick<typeof liveRules, 'show' | 'failed'>) {
  const held = new Map<string, Held>();

  const drop = (matches: (entry: Held) => boolean): void => {
    for (const [key, entry] of held) {
      if (matches(entry)) {
        rules.failed(entry.preview);
        held.delete(key);
      }
    }
  };
  const send = (place: NewRulePlace, write: NewRuleWrite): { readonly preview: LiveRulePreview; readonly edit: LiveRuleEdit } | undefined => {
    // Parsed here as the frame will parse it, so the panel never sends what the frame refuses.
    const target = parseLiveRuleTarget({ ...place.rule, property: write.prop });
    if (target === undefined) {
      return undefined;
    }
    // The same property under another selector or context: the edit moved, and the old preview goes with it.
    const key = liveRuleKey(target);
    drop((entry) => entry.phase === 'live' && entry.property === write.prop && liveRuleKey(entry.preview.target) !== key);
    const edit: LiveRuleEdit = { kind: 'value', value: write.value, important: write.important };
    held.delete(key);
    return { preview: rules.show(target, edit, place.create), edit };
  };

  return {
    /** Shows an uncommitted value (`live`), or one whose write waits for the page's first tag (`waiting`). */
    show(phase: Held['phase'], place: NewRulePlace, write: NewRuleWrite): void {
      const sent = send(place, write);
      if (sent !== undefined) {
        held.set(liveRuleKey(sent.preview.target), { property: write.prop, phase, preview: sent.preview });
      }
    },
    /** Shows a value whose save starts now; the caller reports that save's outcome (settlePreviews). */
    commit: send,
    /** The edit of `property` was abandoned: the page's own value again. */
    revert(property: string): void {
      drop((entry) => entry.phase === 'live' && entry.property === property);
    },
    /** What waited for the first tag was overtaken (one property) or lost with the tag (all of them). */
    dropWaiting(property?: string): void {
      drop((entry) => entry.phase === 'waiting' && (property === undefined || entry.property === property));
    },
  };
}

/** The panel's new-rule previews, sent to whichever canvas frame is registered. */
export const newRulePreviews = createNewRulePreviews(liveRules);
