// The "Inline styles" target: the selected element's `style` attribute, picked
// from its chip at the end of the selector well (SelectorPicker.tsx).
//
// A target kind beside the rule a chip names, not a special case inside it. The
// rest of the panel is unchanged: the resolved style folds the attribute's
// declarations in above every rule (resolveStyle's `inline` input), so with a
// rule picked its overridden values say so, and with the chip picked the
// attribute's values are the selected ones. What changes is where a write goes:
// with the chip picked the card's set, clear and add write the attribute.
//
// The attribute is a plain string (written whole, model/inlineTarget.ts), or an
// expression edited branch by branch (model/inlineBranches.ts): the CSS code section
// picks the branch and edits its text, and the panel's controls edit the same
// branch's declarations. An instance's style lives in its component file, and its
// edits are written there (model/componentStyleWrite.ts), unless the component
// combines the instance's own style with its own (model/componentStyleForwarding.ts):
// then the instance's tag is written. An expression the conditional model cannot
// read is shown read-only, with the controls disabled.

import { useTranslate, useTranslateDescribed } from '../../../lib/i18n/useTranslate';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { assert } from '../../../../shared/core/assert';
import { readInlineStyle } from '../../../../shared/engine/inlineStyle';
import type { StyleDeclaration } from '../../../../shared/engine/intent';
import { findNode, getHost, onHostChange, type HostNode } from '../model/host';
import { writtenValue } from '../model/lengthUnit';
import { componentSource } from '../model/componentSourceCache';
import { componentStyleText, writeComponentStyle } from '../model/componentStyleWrite';
import { readStyleBranches, writeStyleBranch, type StyleBranch } from '../model/inlineBranches';
import {
  INLINE_STYLE_SELECTOR,
  chipInlineStyle,
  inlineChipShown,
  inlineDeclaration,
  inlineEditBase,
  heldUntilTaken,
  inlineStyleOf,
  inlineStyleWrite,
  plainStyleBranch,
  plainStyleCommit,
  selectedBranch,
  type HeldInlineWrite,
  type InlineStyle,
} from '../model/inlineTarget';
import type { ElementSnapshot } from '../model/styleTypes';
import type { InlineResolveInput } from '../model/resolved';
import { hoverStyle } from '../model/liveRuleEdits';
import { canvasPreviewProp, SELECTED_ELEMENT_PREVIEW } from './canvasPreview';
import { usePseudoTarget } from './editorModel';
import type { LiveSetProp, SetProp } from './EditorBasics';
import type { InlineBranchView } from './InlineBranchEditor';
import type { StyleCardProps } from './QueryForms';
import { readableStyleCode, readableStyleText } from '../model/inlineCode';
import { instanceStyleBlock, type InstanceStyleBlock, type StyledInstance } from '../model/componentStyleForwarding';
import { inlineDefault } from '../model/inlineDefault'; // Design mode (experimental): docs/design-mode/REMOVE.md

/** Whether a write of the attribute went out, or was turned down with its reason shown. */
type WriteStart = 'started' | 'refused';

/** The chip as the well draws it. */
export interface InlineChip {
  /** `editable`: a plain declaration list; `code`: an expression (`{}` icon), edited by branch or read-only. */
  readonly state: 'editable' | 'code';
  readonly active: boolean;
  readonly onSelect: () => void;
  readonly onDeselect: () => void;
  /** Remove the attribute; undefined when the panel cannot. */
  readonly onClear: (() => void) | undefined;
  /** Why the target takes no edit here, said in its tooltip; undefined while the chip's own words hold. */
  readonly lockedReason?: string | undefined;
}

/** What the CSS code section shows for the picked chip, in place of the rules. */
export type InlineCodeView =
  { readonly kind: 'branches'; readonly view: InlineBranchView } | { readonly kind: 'readonly'; readonly code: string; readonly reason: string };

/** The last word on one node's target: its chip was picked, or left for the rules. */
export interface InlinePick {
  readonly nodeId: string;
  readonly target: 'attribute' | 'rule';
}

/** The selected element's attribute, and whether its chip is the edit target. */
export function useInlineState() {
  const node = useSelectedHostNode();
  const attribute = node?.props?.['style'];
  // Read again only when the attribute itself changes, not on every host render.
  const ownStyle = useMemo(() => inlineStyleOf(attribute === undefined ? undefined : { props: { style: attribute } }), [attribute]);
  // Whether the chip was picked or left, and on which node: it says nothing about another selection.
  const [pick, setPick] = useState<InlinePick | undefined>(undefined);
  // The branch edited, by its place in the chain; a missing key falls back to the first.
  const [branchKey, setBranchKey] = useState<string | undefined>(undefined);
  const nodeId = node?.id;
  const writable = getHost().setInlineStyle !== undefined;
  const pseudo = usePseudoTarget() !== undefined;
  // An instance renders its component's element, whose attribute its component writes.
  const instance = node?.kind === 'component';
  // Where the attribute is the default (model/inlineDefault.ts), each newly selected element starts on its chip:
  // what was said about the element before is forgotten, while rendering, so no frame shows it first.
  if (pick !== undefined && nodeId !== undefined && pick.nodeId !== nodeId && inlineDefault() === 'inline') {
    setPick(undefined);
  }
  return { ownStyle, nodeId, pick, setPick, branchKey, setBranchKey, writable, pseudo, instance };
}

export type InlineState = ReturnType<typeof useInlineState>;

/**
 * The style the chip stands for: the node's own attribute, or, for an instance with
 * none, the one its component writes, read from the component file when it is held
 * (the canvas's rendered attribute says whether there is one at all).
 */
export function chipStyleOf(inline: Pick<InlineState, 'ownStyle' | 'instance'>, snapshot: ElementSnapshot | undefined): InlineStyle {
  const path = inline.instance ? getHost().selectedComponentPath : undefined;
  const text = path === undefined ? undefined : componentSource(path);
  return chipInlineStyle(inline.ownStyle, {
    instance: inline.instance,
    style: snapshot?.attributes['style'],
    component: path === undefined || text === undefined ? undefined : { path, text },
  });
}

/** Whether the chip is in the well, and whether it is the edit target. */
export function inlineTargetOf(inline: InlineState, style: InlineStyle): { readonly shown: boolean; readonly active: boolean } {
  const shown = inlineChipShown(style, { writable: inline.writable, pseudo: inline.pseudo }) || startsInline(style, inline);
  const active = shown && inline.nodeId !== undefined && attributePicked(inline, inline.nodeId);
  return { shown, active };
}

// Decided from what is known while rendering, never in an effect: picked after the commit, the default left the
// rules' own default (useTokenDefault), which runs when the element's classes arrive, to select a class beside it.
function attributePicked(inline: Pick<InlineState, 'pick'>, nodeId: string): boolean {
  if (inline.pick?.nodeId === nodeId) {
    return inline.pick.target === 'attribute';
  }
  return inlineDefault() === 'inline';
}

// With inline as the default (model/inlineDefault.ts), the chip stands in the well even before the element has
// a style attribute, so the first edit writes one.
function startsInline(style: InlineStyle, inline: Pick<InlineState, 'writable' | 'pseudo'>): boolean {
  return style.kind === 'none' && inline.writable && !inline.pseudo && inlineDefault() === 'inline';
}

/** Whether the attribute is the edit target now. While it is, the panel's query is Base: a style attribute
 *  cannot sit inside a query (useEditorContexts.ts useStyleContexts holds that). */
export function inlineActiveOf(inline: InlineState, snapshot: ElementSnapshot | undefined): boolean {
  return inlineTargetOf(inline, chipStyleOf(inline, snapshot)).active;
}

/** What resolveStyle folds in: the attribute's declarations, or the edited branch's. */
export function inlineResolveInput(input: {
  readonly style: InlineStyle;
  readonly active: boolean;
  readonly branchKey: string | undefined;
}): InlineResolveInput | undefined {
  const { style, active } = input;
  switch (style.kind) {
    case 'declarations':
      return { declarations: style.declarations, selected: active };
    case 'branched': {
      // A branch whose text is not a declaration list shows nothing in the controls.
      const declarations = readInlineStyle(selectedBranch(style, input.branchKey).body) ?? [];
      return { declarations, selected: active };
    }
    case 'none':
    case 'code':
      return undefined;
    default: {
      const exhaustive: never = style;
      return exhaustive;
    }
  }
}

/**
 * The card with the inline target applied: the chip in the well, picking a rule
 * leaving it, and, while it is picked, every write going to the attribute.
 */
export function useInlineCard(
  card: StyleCardProps,
  inline: InlineState,
  panel: {
    readonly deselect: () => void;
    readonly setSaveError: (message: string | undefined) => void;
    /** Picks Base as the breakpoint dropdown does, for the person's own pick of the chip. */
    readonly showBase: () => void;
  },
): StyleCardProps {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const { nodeId, setPick, branchKey, setBranchKey } = inline;
  const { deselect, setSaveError, showBase } = panel;
  const style = chipStyleOf(inline, card.snapshot);
  const { shown, active } = inlineTargetOf(inline, style);
  const heldRef = useRef<HeldInlineWrite | undefined>(undefined);
  useForgetHeldWrite(heldRef, nodeId);
  const refuse = (message: string): void => setSaveError(message);

  // A plain string: the whole attribute's next text.
  const writeDeclarations = (properties: readonly string[], declaration: StyleDeclaration): WriteStart => {
    const host = getHost();
    if (nodeId === undefined || host.setInlineStyle === undefined) {
      return 'refused';
    }
    const hostText = attributeText(findNode(host.nodes, nodeId), 'string');
    const outcome = inlineStyleWrite(inlineEditBase(hostText, nodeId, heldRef.current), properties, declaration);
    if (outcome.tag === 'refused') {
      refuse(translateDescribed(outcome));
      return 'refused';
    }
    setSaveError(undefined);
    heldRef.current = { nodeId, base: hostText, next: outcome.next };
    host.setInlineStyle(nodeId, outcome.next === undefined ? undefined : { type: 'string', value: outcome.next });
    return 'started';
  };

  // An expression: one branch's text replaced, then written where the expression lives.
  const writeBranch = (body: (branch: StyleBranch) => string | undefined): WriteStart => {
    if (style.kind !== 'branched' || nodeId === undefined) {
      return 'refused';
    }
    const current = currentExpression(style, nodeId, heldRef.current);
    const read = current === undefined ? undefined : readStyleBranches(current);
    if (current === undefined || read?.tag !== 'branches') {
      refuse(translate('styleModel.embed.inline.changedShape'));
      return 'refused';
    }
    const branch = read.branches.find((entry) => entry.key === selectedBranch(style, branchKey).key);
    const nextBody = branch === undefined ? undefined : body(branch);
    if (branch === undefined || nextBody === undefined) {
      return 'refused';
    }
    const written = writeStyleBranch(current, branch, nextBody);
    if (written.tag === 'refused') {
      refuse(translateDescribed(written));
      return 'refused';
    }
    setSaveError(undefined);
    writeExpression(style, nodeId, current, written.expression, heldRef, refuse);
    return 'started';
  };
  const writeBranchDeclarations = (properties: readonly string[], declaration: StyleDeclaration): WriteStart => {
    return writeBranch((branch) => {
      const outcome = inlineStyleWrite(branch.body, properties, declaration);
      if (outcome.tag === 'refused') {
        refuse(translateDescribed(outcome));
        return undefined;
      }
      return outcome.next ?? '';
    });
  };
  const write = style.kind === 'branched' ? writeBranchDeclarations : writeDeclarations;

  const select = (): void => {
    if (nodeId === undefined) {
      return;
    }
    // No rule is the target now: the panel shows the attribute's values over the cascade.
    deselect();
    // In the same update as the pick: a style attribute applies at every width, so the dropdown goes to Base.
    // Where the attribute is the default, in Design mode, the canvas width is a frame's own and the pick leaves it
    // and the follow mode alone: the dropdown goes to Base by the target's own rule (useStyleContexts).
    if (inlineDefault() !== 'inline') {
      showBase();
    }
    setPick({ nodeId, target: 'attribute' });
    // The attribute is shown and edited in the CSS code section, so it opens with the pick.
    if (!card.cssCodeOpen) {
      card.onToggleCssCode();
    }
  };
  const leave = (): void => {
    if (nodeId !== undefined) {
      setPick({ nodeId, target: 'rule' });
    }
  };
  const clear = (): void => {
    const host = getHost();
    if (nodeId === undefined || host.setInlineStyle === undefined) {
      return;
    }
    heldRef.current = { nodeId, base: attributeText(findNode(host.nodes, nodeId), 'string'), next: undefined };
    leave();
    host.setInlineStyle(nodeId, undefined);
  };
  const lock = designInstanceLock(style, inline, card.snapshot);
  const lockedReason = lock === undefined ? undefined : translate(LOCK_MESSAGES[lock.block], { file: lock.file });
  const chip: InlineChip | undefined = shown ? inlineChipOf(style, { lockedReason, active, onSelect: select, onDeselect: leave, onClear: clear }) : undefined;
  const withChip: StyleCardProps = {
    ...card,
    inline: chip,
    // The dropdown holds its last settled picture while a new element is read: that picture's query is never
    // shown beside a picked attribute.
    ...(active ? { context: '' } : {}),
    // A query asked for is a place for a rule, so it leaves the attribute, which no query can hold.
    onAddQuery: (query, mode) => {
      leave();
      card.onAddQuery(query, mode);
    },
    // Any rule picked, typed or deselected leaves the attribute.
    onSelectActive: (selector) => {
      leave();
      card.onSelectActive(selector);
    },
    onDeselect: () => {
      leave();
      card.onDeselect();
    },
    onAddSelector: (selector, placement) => {
      leave();
      card.onAddSelector(selector, placement);
    },
    // An override note naming the attribute picks its chip, as one naming a rule picks that rule.
    onSelectSelector: (selector, prop) => {
      if (selector === INLINE_STYLE_SELECTOR) {
        select();
        return;
      }
      leave();
      card.onSelectSelector(selector, prop);
    },
  };
  if (!active) {
    return withChip;
  }
  if (lockedReason !== undefined) {
    return readOnlyCard(withChip, shownCode(style), lockedReason);
  }
  if (style.kind === 'code') {
    return readOnlyCard(withChip, style.code, translateDescribed({ message: style.message, messageRef: style.messageRef }));
  }
  const setProp: SetProp = (prop, typed, important) => {
    const value = writtenValue(prop, typed);
    const start = write([prop], value.trim() === '' ? { tag: 'remove' } : inlineDeclaration(value, { important }));
    // The value under the finger is on the element already, where this write puts it.
    if (start === 'started') {
      hoverStyle.keep(prop, value);
    } else {
      hoverStyle.clear([prop]);
    }
    // Written at once into the page model; the panel's model hears of it on its next change.
    return 'until-model';
  };
  const writes = {
    setProp,
    onAdd: setProp,
    // A live value goes on the element's own style on the canvas, which is where the
    // commit writes it; a cancelled one is taken off again. An expression's branch may not be
    // the one the page renders, so its live value shows once it commits.
    liveSetProp: style.kind === 'branched' ? ignoreLive : canvasPreviewProp(SELECTED_ELEMENT_PREVIEW),
    // The inline write is synchronous, so there is nothing to wait on after it.
    clearProp: (prop: string | string[]) => {
      write(Array.isArray(prop) ? prop : [prop], { tag: 'remove' });
      return Promise.resolve();
    },
  };
  if (style.kind === 'declarations') {
    // The whole list in the CSS code editor, written as the attribute's next text.
    const plain: InlineBranchView = {
      branches: [plainStyleBranch(style.text)],
      selected: plainStyleBranch(style.text),
      onSelect: () => undefined,
      onCommit: (body) => {
        const host = getHost();
        if (nodeId === undefined || host.setInlineStyle === undefined) {
          return;
        }
        const outcome = plainStyleCommit(body);
        if (outcome.tag === 'refused') {
          refuse(translateDescribed(outcome));
          return;
        }
        setSaveError(undefined);
        heldRef.current = { nodeId, base: attributeText(findNode(host.nodes, nodeId), 'string'), next: outcome.next };
        host.setInlineStyle(nodeId, outcome.next === undefined ? undefined : { type: 'string', value: outcome.next });
      },
      writesTo: undefined,
    };
    return { ...withChip, ...writes, sourceNote: undefined, inlineCode: { kind: 'branches', view: plain } };
  }
  if (style.kind === 'none') {
    // No attribute yet: active only while inline is the default (startsInline), and the first write creates it.
    return { ...withChip, ...writes, sourceNote: undefined };
  }
  if (style.kind !== 'branched') {
    // No attribute: never active (inlineTargetOf), so there is nothing to edit.
    return withChip;
  }
  const view: InlineBranchView = {
    branches: style.branches,
    selected: selectedBranch(style, branchKey),
    onSelect: setBranchKey,
    onCommit: (body) => writeBranch(() => body),
    writesTo: style.source.kind === 'component' ? translate('styleModel.embed.inline.writesTo', { file: style.source.fileName }) : undefined,
  };
  return { ...withChip, ...writes, inlineCode: { kind: 'branches', view } };
}

const LOCK_MESSAGES = {
  drops: 'styleModel.inline.reason.componentDrops',
  overrides: 'styleModel.inline.reason.componentWrites',
} as const satisfies Record<InstanceStyleBlock, string>;

/**
 * In Design mode, why an edit of this instance's attribute would be lost or reach other instances; undefined
 * everywhere that is not shown. Design mode starts each selection on this chip, so there it stays selected, locked
 * with why, where the component drops the style or its own value stands in its place now (`style={columns} {...rest}`
 * with columns set), and where the edit would be written into the component's file, which every instance shares.
 * Everywhere else the instance is edited as it always was. In the editor the chip is the person's own pick.
 */
function designInstanceLock(
  style: InlineStyle,
  inline: Pick<InlineState, 'instance' | 'ownStyle'>,
  snapshot: ElementSnapshot | undefined,
): { readonly block: InstanceStyleBlock; readonly file: string } | undefined {
  if (inlineDefault() !== 'inline' || !inline.instance) {
    return undefined;
  }
  const path = getHost().selectedComponentPath;
  if (path === undefined) {
    return undefined;
  }
  const file = path.split(/[\\/]/).pop() ?? path;
  const block = instanceStyleBlock({
    file: path,
    source: componentSource(path),
    own: ownStyleOf(inline.ownStyle),
    rendered: snapshot?.attributes['style'],
  });
  if (block !== undefined) {
    return { block, file };
  }
  const writesComponent = style.kind === 'branched' && style.source.kind === 'component';
  return writesComponent ? { block: 'overrides', file } : undefined;
}

function ownStyleOf(own: InlineStyle): StyledInstance['own'] {
  switch (own.kind) {
    case 'none':
      return { kind: 'none' };
    case 'declarations':
      return { kind: 'string', text: own.text };
    case 'branched':
    case 'code':
      return { kind: 'code' };
    default: {
      const exhaustive: never = own;
      return exhaustive;
    }
  }
}

function inlineChipOf(
  style: InlineStyle,
  chip: Pick<InlineChip, 'lockedReason' | 'active' | 'onSelect' | 'onDeselect'> & { readonly onClear: () => void },
): InlineChip {
  const locked = chip.lockedReason !== undefined;
  // No attribute yet (startsInline) is a style to write, not code.
  const editable = !locked && (style.kind === 'declarations' || style.kind === 'none');
  const clearable = !locked && style.kind === 'declarations' && style.declarations.length > 0;
  return { ...chip, state: editable ? 'editable' : 'code', onClear: clearable ? chip.onClear : undefined };
}

// What a locked target's code section shows.
function shownCode(style: InlineStyle): string {
  switch (style.kind) {
    case 'code':
      return style.code;
    case 'branched':
      return readableStyleCode(style.expression);
    case 'declarations':
      return readableStyleText(style.text);
    case 'none':
      return readableStyleText('');
    default: {
      const exhaustive: never = style;
      return exhaustive;
    }
  }
}

// Read-only, with why: the controls stay, disabled, and say it on hover (StyleCard.tsx).
function readOnlyCard(card: StyleCardProps, code: string, reason: string): StyleCardProps {
  return {
    ...card,
    inlineCode: { kind: 'readonly', code, reason },
    setProp: ignoreWrite,
    onAdd: ignoreAdd,
    liveSetProp: ignoreLive,
    clearProp: () => Promise.resolve(),
  };
}

// The read-only target writes nothing.
const ignoreWrite: SetProp = () => undefined;
const ignoreAdd = (): void => undefined;
const ignoreLive: LiveSetProp = () => undefined;

// The expression as it stands: the node's attribute (or the write not yet in it),
// or the component file's, read fresh from the cache a write updates at once.
function currentExpression(style: Extract<InlineStyle, { kind: 'branched' }>, nodeId: string, held: HeldInlineWrite | undefined): string | undefined {
  const source = style.source;
  switch (source.kind) {
    case 'node': {
      const hostText = attributeText(findNode(getHost().nodes, nodeId), 'expr');
      return inlineEditBase(hostText, nodeId, held);
    }
    case 'component': {
      const text = componentSource(source.path) ?? source.text;
      const span = text.slice(source.start, source.end);
      // The file moved under the span: the cached style is stale until it is read again.
      return span === style.expression || text === source.text ? span : undefined;
    }
    default: {
      const exhaustive: never = source;
      return exhaustive;
    }
  }
}

function writeExpression(
  style: Extract<InlineStyle, { kind: 'branched' }>,
  nodeId: string,
  current: string,
  next: string,
  heldRef: { current: HeldInlineWrite | undefined },
  refuse: (message: string) => void,
): void {
  const source = style.source;
  switch (source.kind) {
    case 'node': {
      const host = getHost();
      assert(host.setInlineStyle !== undefined, 'writeExpression: a node expression is shown only where the host writes');
      heldRef.current = { nodeId, base: attributeText(findNode(host.nodes, nodeId), 'expr'), next };
      host.setInlineStyle(nodeId, { type: 'expr', value: next });
      return;
    }
    case 'component': {
      const before = componentSource(source.path) ?? source.text;
      assert(before.slice(source.start, source.end) === current, 'writeExpression: the expression is where the file says');
      const after = componentStyleText({ text: before, start: source.start, end: source.end }, next);
      void writeComponentStyle(source.path, source.fileName, { before, after }).catch((error: unknown) => refuse(String(error)));
      return;
    }
    default: {
      const exhaustive: never = source;
      return exhaustive;
    }
  }
}

function attributeText(node: HostNode | undefined, type: 'string' | 'expr'): string | undefined {
  const attribute = node?.props?.['style'];
  if (attribute?.type !== type) {
    return undefined;
  }
  return attribute.value;
}

// A held write belongs to one element; a new selection starts from the host. It also ends
// the moment the page model shows its result (heldUntilTaken): an undo after it returns the
// attribute to the held write's starting text, which must then read as the attribute.
function useForgetHeldWrite(heldRef: { current: HeldInlineWrite | undefined }, nodeId: string | undefined): void {
  useEffect(() => {
    if (heldRef.current !== undefined && heldRef.current.nodeId !== nodeId) {
      heldRef.current = undefined;
    }
  }, [heldRef, nodeId]);
  useEffect(() => {
    const forgetTaken = (): void => {
      const held = heldRef.current;
      if (held === undefined) {
        return;
      }
      const node = findNode(getHost().nodes, held.nodeId);
      heldRef.current = heldUntilTaken(held, [attributeText(node, 'string'), attributeText(node, 'expr')]);
      assert(heldRef.current === undefined || heldRef.current === held, 'useForgetHeldWrite: a hold is kept or dropped, never changed');
    };
    return onHostChange(forgetTaken);
  }, [heldRef]);
}

// The selected node, read while rendering and followed through host changes. Kept in
// state, it was one commit behind the host: on a switch the next element's first frame
// showed the previous element's inline style (its color, its letter spacing) in the
// fields. StylePanel publishes the host before this renders, so the read is current; the
// subscription re-renders for host changes that arrive without a render of the panel, and only
// when the selected node itself changed: this hook sits in the panel's root, and re-rendering it
// on every host change (two per page edit, more for the canvas's reports) drew the whole panel
// again each time (docs/perf/edit-latency.md, "Panel redraws").
function useSelectedHostNode(): HostNode | undefined {
  return useSyncExternalStore(onHostChange, readSelectedNode);
}

function readSelectedNode(): HostNode | undefined {
  const host = getHost();
  return host.selectedId === undefined ? undefined : findNode(host.nodes, host.selectedId);
}
