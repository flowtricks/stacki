// Settling the panel after a change: upgrading the default selector, and
// re-syncing focus when the context moves (EmbedEditor.tsx).

import { described } from '../../../../shared/properties/i18n/messageRef';
import { useTranslate, useTranslateDescribed } from '../../../lib/i18n/useTranslate';
import { PLACEMENT_END } from '../../../editor/classAttr';
import { useEffect, useRef, useState } from 'react';
import { hslaToRgba } from '../model/colorWrite';
import { contextKeyOf, editableRuleFor, selectedRulesSetting, type SourceKey } from '../model/resolved';
import { mediaParamsForBreakpoint, optionsFor } from '../model/nativeStyles';
import { createRuleInPlacedQuery, ensureNestPath, ensureQueryBlock, parseNestedInput, type NestStep } from '../model/css';
import {
  applyNativePropertyAt,
  applyNativeToNewBaseClass,
  blankStyleDocument,
  nativeStylingAvailable,
  rebuildRules,
  removeNativePropertyAt,
  webflowApi,
  writeEmbedDocument,
  writeFirstStyleBlock,
  type EmbedDocument,
} from '../model/webflow';
import { findNode, getHost, walkNodes } from '../model/host';
import { authoredClassTokens } from '../model/webflowElement';
import { isCreateStyleTagKey } from '../model/newStyleTarget';
import { getNewStyleTagSettings, newRuleWrappers } from '../model/newStyleTagSettings';
import { isAutoClassSelector, planFirstStyles, type FirstStylesPlan } from '../model/firstStyleBlock';
import { newRulePlace, newRulePreviews, type NewRulePlace } from '../model/newRulePreviews';
import { FirstTagLane } from '../model/firstTagLane';
import { assert } from '../../../../shared/core/assert';
import { type PropWrite, type WriteSettle } from './EditorBasics';
import {
  upgradedDefault,
  type EmbedRegion,
  embedWriteTarget,
  placedQueryTarget,
  createRuleForWrite,
  type NativeAttempt,
  pseudoLayerChips,
  readPanelLayer,
  styledSelectorsFor,
  hasTypedPath,
  takeTypedPath,
  type TypedPaths,
} from './editorModel';
import { EMBED_ONLY_PROPS } from './ResolvedRows';
import { isGlobalSelector } from '../model/selectors';
import { asQuery } from './SelectorPicker';
import { useEditorRefs, useBusyState, useScanState, useSelectionState, useNativeState, usePendingWrites } from './useEditorFoundation';
import { useRefresh, useRefreshDerived } from './useEditorScanning';
import { settlePreviews, usePropEdits, useElementTokens } from './useEditorRuleEdits';
import { useTokenDefault, useActiveSelector, useSelectorPick, useTypedSelector } from './useEditorElement';
import { useStyleContexts, useNativeTarget, useResolved } from './useEditorContexts';
import { useNativeRefresh, useNativeOps } from './useEditorNative';
export { useNativeRefresh, useNativeOps } from './useEditorNative';

// Upgrade a new element's default selector to one styled in the context.
export function useDefaultUpgrade(
  selectionState: ReturnType<typeof useSelectionState>,
  nativeState: ReturnType<typeof useNativeState>,
  elementTokens: ReturnType<typeof useElementTokens>,
  tokenDefault: ReturnType<typeof useTokenDefault>,
  selectorPick: ReturnType<typeof useSelectorPick>,
  styleContextsHook: ReturnType<typeof useStyleContexts>,
) {
  const { context, defaultTokensRef, pendingDefaultRef } = selectionState;
  const { nativeIdentityRef, nativeModel } = nativeState;
  const { model, snapshot, tokens } = elementTokens;
  const { elementIdentity } = tokenDefault;
  const { selectActiveSelector } = selectorPick;
  const { styleContexts } = styleContextsHook;

  // On selecting a new element, upgrade the raw all-classes default to the strongest
  // selector actually STYLED in the current context — so if `.media_card_title` is
  // styled in `@container (…)` but the full combo isn't, we land on `.media_card_title`.
  // Runs once the model is ready for the new element; skips if you already picked.
  //
  // Decided during render, not in an effect, for the reason useTokenDefault gives: an
  // effect commits the raw default first, so every switch to an element whose first
  // class is unstyled painted a frame with no highlighted chip and the fields keyed to
  // the raw default, then remounted them (TypographySection is keyed by the selector),
  // closing any menu opened in between. Setting the pick while rendering makes React
  // render again before anything is painted; pendingDefaultRef makes it run once.
  if (pendingDefaultRef.current && model) {
    upgradeDefault();
  }
  function upgradeDefault(): void {
    if (!model) {
      return;
    }
    // Wait until nativeModel is the CURRENT element's — it loads via a separate async
    // effect and lags the embed model on a switch. Defaulting off a stale nativeModel
    // would pick the previous element's native selectors (and clobber pendingDefaultRef),
    // leaving that selector stuck as a pending chip. Re-runs when nativeModel catches up.
    // With no native styling (nativeStubs.ts) that read always answers empty, so there is
    // nothing to wait for: waiting on it held the pick a commit behind the chips.
    if (nativeStylingAvailable() && nativeIdentityRef.current !== elementIdentity) {
      return;
    }
    const activeContext = styleContexts.find((entry) => entry.key === context);
    if (!activeContext) {
      return;
    }
    // The element's default is one of its own selectors, never its ::after's.
    const styled = pseudoLayerChips(styledSelectorsFor(model, nativeModel, activeContext), readPanelLayer()).filter((entry) => entry.inContext !== false);
    // Nothing styled yet — likely mid-scan (embeds still streaming). Leave the default
    // armed so we retry as they arrive, instead of committing to the unstyled combo.
    if (!styled.length) {
      return;
    }
    pendingDefaultRef.current = false;
    // A global selector must never become the default. It matches nearly every
    // element, so picking one would both force its (hidden) chip back on screen
    // and point the style fields at a rule that isn't about this element —
    // editing `:focus-visible` here would restyle the whole site. With only
    // globals styling this element, the composed token selector stays the pick.
    const local = styled.filter((entry) => !isGlobalSelector(entry.text));
    if (!local.length) {
      return;
    }
    // Use the FRESH default the effect just set (not `activeSelector`, which is still
    // the previous element's here).
    const initial = upgradedDefault(local, {
      tokens,
      classList: snapshot?.classList ?? [],
      defaultTokens: defaultTokensRef.current,
    });
    if (initial !== undefined) {
      selectActiveSelector(initial.text);
    }
  }
}

// Re-read the selection when the panel regains focus.
export function useFocusResync(
  editorRefs: ReturnType<typeof useEditorRefs>,
  refreshHook: ReturnType<typeof useRefresh>,
  nativeRefresh: ReturnType<typeof useNativeRefresh>,
) {
  const { busyRef } = editorRefs;
  const { refresh } = refreshHook;
  const { refreshNative } = nativeRefresh;

  // Sync back edits made in the Designer itself — adding/removing a class, changing
  // a value in Webflow's native style panel, or editing another embed. Webflow fires
  // no event for these, so re-read the current selection whenever the panel regains
  // focus (the user returns to it after acting on the canvas / native panel). refresh
  // re-reads the element's classes + embeds (class changes flow through to the native
  // read via elementIdentity); refreshNative catches native value edits that leave the
  // class set unchanged.
  useEffect(() => {
    const api = webflowApi();
    if (!api?.getSelectedElement) {
      return;
    }
    let timer: number | undefined = undefined;
    const resync = () => {
      // Don't fight an in-progress write or an active edit inside the panel.
      if (busyRef.current) {
        return;
      }
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) {
        return;
      }
      if (timer !== undefined) {
        return;
      }
      timer = window.setTimeout(() => {
        timer = undefined;
        void api.getSelectedElement?.().then((element) => {
          if (!element || busyRef.current) {
            return;
          }
          void refresh(element);
          void refreshNative();
        });
      }, 150);
    };
    const onVisible = () => {
      if (!document.hidden) {
        resync();
      }
    };
    window.addEventListener('focus', resync);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
      window.removeEventListener('focus', resync);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh, refreshNative, busyRef]);
}

/** Where a new rule is written, and what else its write does. */
interface NewRuleWhere {
  readonly embedDocument: EmbedDocument;
  readonly region: EmbedRegion;
  readonly embedContext: string | undefined;
  readonly wrapper: string | undefined;
  readonly bpMedia: string | undefined;
  readonly selector: string;
  /** First styles (model/firstStyleBlock.ts): what else the write has to do besides
   *  adding a rule. Absent in every ordinary write. */
  readonly firstStyles?: Exclude<FirstStylesPlan, { kind: 'normal' | 'refused' }>;
}

// The canvas place of a new rule. A rule written nested in another has none: the frame looks
// rules up by the selector they compile to, and shows this one when the save has rendered.
function canvasPlaceOf(where: NewRuleWhere, typedPaths: TypedPaths): NewRulePlace | undefined {
  if (where.wrapper !== undefined || hasTypedPath(typedPaths, where.selector, where.embedContext ?? '')) {
    return undefined;
  }
  const { firstStyles } = where;
  const addsClass = firstStyles !== undefined && firstStyles.kind !== 'block';
  return newRulePlace({ ...where, subject: addsClass ? 'element' : 'selector' });
}

// Create the picked selector's rule in an embed.
export function useWriteNewRule(
  busyState: ReturnType<typeof useBusyState>,
  scanState: ReturnType<typeof useScanState>,
  pendingWrites: ReturnType<typeof usePendingWrites>,
  refreshDerivedHook: ReturnType<typeof useRefreshDerived>,
  selectorPick: ReturnType<typeof useSelectorPick>,
  resolvedHook: ReturnType<typeof useResolved>,
  editorRefs: ReturnType<typeof useEditorRefs>,
  nativeState: ReturnType<typeof useNativeState>,
) {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const { setBusyBoth, setSaveError } = busyState;
  const { setStatus } = scanState;
  const { settleEmbedWrite } = pendingWrites;
  const { refreshDerived } = refreshDerivedHook;
  const { selectActiveSelector, typedPathsRef } = selectorPick;
  const { primedRef } = editorRefs;
  const { manualSourcePickRef } = nativeState;
  const { resolved } = resolvedHook;

  // Writes target the picked selector's rule in the current context/state, and
  // create that rule on the first edit when it doesn't exist yet.
  const selectedRule = resolved?.selectedRule ?? undefined;
  // Where one property's edit goes: the rule its shown value comes from.
  const ruleFor = (prop: string) => (resolved ? editableRuleFor(resolved, prop) : undefined);
  // Every rule of the pick that sets a property — what clearing it empties.
  const rulesSetting = (prop: string) => (resolved ? selectedRulesSetting(resolved, prop) : []);
  // Create the picked selector's rule in the target embed, write the embed, and
  // refresh the panel's model. `writes` are one or more properties of that one rule, written
  // as ONE edit: the first tag of a page takes every side a Shift-drag commits (firstTagLane.ts).
  // Resolves to whether the write landed.
  const writeNewRule = (where: NewRuleWhere, writes: readonly PropWrite[]): Promise<boolean> => {
    // The canvas shows the rule before its save lands, as it does an edit of one that exists.
    const place = canvasPlaceOf(where, typedPathsRef.current);
    const previews = place === undefined ? [] : writes.map((write) => newRulePreviews.commit(place, write)).filter((sent) => sent !== undefined);
    const saving = saveNewRule(where, writes);
    settlePreviews(saving, previews);
    return saving;
  };
  const saveNewRule = async (where: NewRuleWhere, writes: readonly PropWrite[]): Promise<boolean> => {
    const { embedDocument, region, embedContext, wrapper, bpMedia, firstStyles } = where;
    const fullSelector = where.selector;
    assert(writes.length > 0, 'writeNewRule: a new rule is written with at least one property');
    assert(fullSelector.length > 0, 'writeNewRule: a new rule has a selector');
    setBusyBoth(true);
    setStatus('Saving…'); // i18n-ignore: write-only status, never rendered.
    // try/finally so `busy` always clears even if creating the rule / writing throws
    // (a stuck busy would disable every button in the panel).
    try {
      // The class goes on first when sources exist: the rule is built into a live document
      // below, and a refused class must not leave a rule in it that was never written.
      if (firstStyles?.kind === 'class') {
        const outcome = (await getHost().addClass?.(firstStyles.className, PLACEMENT_END)) ?? {
          tag: 'refused',
          ...described('styleModel.embed.hook.pageCannotTakeClass'),
        };
        if (outcome.tag === 'refused') {
          setSaveError(translate('styleModel.embed.hook.classNotOnElement', { selector: fullSelector, reason: translateDescribed(outcome) }));
          return false;
        }
      }
      const nested = takeTypedPath(typedPathsRef.current, fullSelector, embedContext ?? '');
      // The scope's template applies to a `<style>` tag. A stylesheet gets the same treatment only when it is the file
      // the scope chose: the rule goes where the file's own layers or marker say (newStyleLocations.ts fileRuleWrappers).
      // Any other stylesheet is written as ever, at its top level.
      const templateWrappers = newRuleWrappers(embedDocument.source, embedDocument.code);
      // Every write runs, one after another into the same rule (createRuleForWrite merges by selector).
      const created = writes.map((write) =>
        createRuleForWrite(region, {
          templateWrappers,
          nested,
          bpMedia,
          embedContext,
          wrapper,
          selector: fullSelector,
          write,
        }),
      );
      if (!created.includes(true)) {
        setStatus('Nothing to save.'); // i18n-ignore: write-only status, never rendered.
        return false;
      }
      const result =
        firstStyles !== undefined && firstStyles.kind !== 'class'
          ? await writeFirstStyleBlock(embedDocument, {
              className: firstStyles.kind === 'block-and-class' ? firstStyles.className : undefined,
              attributes: getNewStyleTagSettings().attributes,
            })
          : await writeEmbedDocument(embedDocument);
      if (firstStyles !== undefined && result.ok) {
        // The element changed, so what the canvas matched for these selectors no longer
        // holds (as for a class typed into the selector box), and the new class is the pick.
        primedRef.current = undefined;
        // The tag now exists, so a pick of the virtual "Create <style>" entry has nothing to point
        // at: the selector has a home again and "Add custom styles in" follows it (selectorHome.ts).
        manualSourcePickRef.current = undefined;
        selectActiveSelector(fullSelector);
      }
      await refreshDerived();
      if (!settleEmbedWrite(embedDocument, result, 'rule')) {
        return false;
      }
      setStatus(`Added ${fullSelector}.`); // i18n-ignore: write-only status, never rendered.
      return true;
    } finally {
      setBusyBoth(false);
    }
  };
  /** Shows a value on the canvas for a rule no write has made yet: under the finger, or waiting for the page's first tag. */
  const previewNewRule = (phase: 'live' | 'waiting', where: NewRuleWhere, write: PropWrite): void => {
    const place = canvasPlaceOf(where, typedPathsRef.current);
    if (place !== undefined) {
      newRulePreviews.show(phase, place, write);
    }
  };
  return { previewNewRule, selectedRule, ruleFor, rulesSetting, writeNewRule };
}

// Create a rule for the pick in the current context.
export function useCreateRule(
  busyState: ReturnType<typeof useBusyState>,
  scanState: ReturnType<typeof useScanState>,
  pendingWrites: ReturnType<typeof usePendingWrites>,
  elementTokens: ReturnType<typeof useElementTokens>,
  activeSelectorHook: ReturnType<typeof useActiveSelector>,
  styleContextsHook: ReturnType<typeof useStyleContexts>,
  resolvedHook: ReturnType<typeof useResolved>,
  writeNewRuleHook: ReturnType<typeof useWriteNewRule>,
) {
  const translateDescribed = useTranslateDescribed();
  const { setStatus } = scanState;
  const { setSaveError } = busyState;
  const { documentByKey } = pendingWrites;
  const { model, snapshot } = elementTokens;
  const { activeSelector } = activeSelectorHook;
  const { currentContext } = styleContextsHook;
  const { selectedEmbedKey } = resolvedHook;
  const { previewNewRule, writeNewRule } = writeNewRuleHook;

  // The tag this page's first styles are creating, if they are (model/firstTagLane.ts). One per
  // panel: it outlives renders, and every write the panel makes before the scan shows the tag
  // goes through it instead of planning a tag of its own.
  const [firstTagLane] = useState(() => new FirstTagLane());
  const createSelectedRule = (write: PropWrite, selectorOverride?: string) => {
    const requested = selectorOverride ?? activeSelector;
    // A tag is on its way for this file: this write lands in it, never in a tag of its own.
    if (firstTagLane.holds(getHost().openFilePath)) {
      firstTagLane.join(requested, write);
      const waiting = laneTarget(requested);
      if (waiting !== undefined) {
        previewNewRule('waiting', waiting, write);
      }
      return 'until-model'; // Written with the tag, later: the panel's model shows it then.
    }
    return createRules([write], requested);
  };
  // A write or clear of `prop` that goes straight to a rule the scan already shows, while the lane
  // still holds the writes that waited for the new tag: the older waiting value is dropped, or the
  // drain would write it over this newer one (firstTagLane.ts supersede).
  const supersedeFirstTagWrite = (prop: string): void => {
    if (firstTagLane.holds(getHost().openFilePath)) {
      firstTagLane.supersede(activeSelector, prop);
      newRulePreviews.dropWaiting(prop);
    }
  };
  // A Webflow-breakpoint context with no equivalent embed query yet writes into a
  // synthesized @media block; otherwise the embed's base or existing query block.
  const contextBpMedia = () =>
    currentContext.embedAtContext === undefined && currentContext.breakpoint && currentContext.breakpoint !== 'main'
      ? mediaParamsForBreakpoint(currentContext.breakpoint)
      : undefined;
  // Settles once the new rule is written and the model rebuilt (EditorBasics.ts WriteSettle).
  const createRules = (writes: readonly PropWrite[], requested: string): WriteSettle => {
    assert(writes.length > 0, 'createRules: at least one property is written');
    const embedContext = currentContext.embedAtContext;
    const bpMedia = contextBpMedia();
    // Write into the chosen embed when one is selected; otherwise the embed of a
    // matching rule in this context (or the first embed).
    const where = newRuleTarget();
    const plan = firstStylesPlan(requested);
    if (plan.kind === 'refused') {
      setSaveError(translateDescribed(plan));
      return undefined;
    }
    if (plan.kind === 'normal') {
      if (!where) {
        setStatus('No embed here to write to — add an HTML embed first.'); // i18n-ignore: write-only status, never rendered.
        return undefined;
      }
      return writeNewRule({ ...where, embedContext, wrapper: currentContext.wrapper, bpMedia, selector: requested }, writes);
    }
    // First styles (model/firstStyleBlock.ts). With a block already there the rule goes into it
    // and the class is put on first.
    if (plan.kind === 'class') {
      if (!where) {
        setStatus('No embed here to write to — add an HTML embed first.'); // i18n-ignore: write-only status, never rendered.
        return undefined;
      }
      return writeNewRule({ ...where, embedContext, wrapper: currentContext.wrapper, bpMedia, selector: `.${plan.className}`, firstStyles: plan }, writes);
    }
    // A new tag. It is built in a blank document and handed to the host with its class, as one
    // edit, after every write of this same event has joined it: the four sides of a Shift-drag
    // arrive as four calls, one after another, before any of them could land.
    const filePath = getHost().openFilePath;
    const blank = blankTarget();
    if (filePath === undefined || blank === undefined) {
      setStatus('No embed here to write to — add an HTML embed first.'); // i18n-ignore: write-only status, never rendered.
      return undefined;
    }
    const selector = plan.kind === 'block' ? requested : `.${plan.className}`;
    firstTagLane.open({ filePath, requested, selector, addsClass: plan.kind === 'block-and-class', knownKeys: documentByKey.keys() });
    for (const write of writes) {
      firstTagLane.join(requested, write);
    }
    queueMicrotask(() => {
      const first = firstTagLane.takeFirstWrites();
      void writeNewRule({ ...blank, embedContext, wrapper: currentContext.wrapper, bpMedia, selector, firstStyles: plan }, first).then(
        (landed) => settleLane(landed ? 'written' : 'failed'),
        () => settleLane('failed'),
      );
    });
    return 'until-model'; // The tag is written in a later task, with its writes: the model shows them then.
  };
  const settleLane = (outcome: 'written' | 'failed'): void => {
    firstTagLane.settle(outcome);
    if (outcome === 'failed') {
      newRulePreviews.dropWaiting(); // What waited for the tag is let go with it.
    }
  };
  // Where a write that waits for the page's first tag will land: in that tag, under the lane's selector.
  const laneTarget = (requested: string): NewRuleWhere | undefined => {
    const blank = blankTarget();
    if (blank === undefined) {
      return undefined;
    }
    const { selector, addsClass } = firstTagLane.ruleOf(requested);
    const where = { ...blank, embedContext: currentContext.embedAtContext, wrapper: currentContext.wrapper, bpMedia: contextBpMedia(), selector };
    return addsClass ? { ...where, firstStyles: { kind: 'block-and-class', className: selector.slice(1) } } : where;
  };
  // Where createRules would write a rule for `requested` now, with nothing written; undefined where it would write none.
  const plannedTarget = (requested: string): NewRuleWhere | undefined => {
    const plan = firstStylesPlan(requested);
    if (plan.kind === 'refused') {
      return undefined;
    }
    const target = plan.kind === 'normal' || plan.kind === 'class' ? newRuleTarget() : blankTarget();
    if (target === undefined) {
      return undefined;
    }
    const where = { ...target, embedContext: currentContext.embedAtContext, wrapper: currentContext.wrapper, bpMedia: contextBpMedia() };
    if (plan.kind === 'normal') {
      return { ...where, selector: requested };
    }
    return { ...where, selector: plan.kind === 'block' ? requested : `.${plan.className}`, firstStyles: plan };
  };
  // A drag asks once per frame, and the answer reads every source of the project, so it is kept for as long as
  // everything it was read from is the same.
  const plannedRef = useRef<{ readonly from: readonly unknown[]; readonly where: NewRuleWhere | undefined } | undefined>(undefined);
  // A live write (a drag, typing) where the pick has no rule yet. Only the canvas gets it: the rule, the tag
  // and the class it may need are one edit, the commit's, so an abandoned drag leaves nothing in the file.
  const liveCreateRule = (write: PropWrite, selectorOverride?: string): void => {
    const requested = selectorOverride ?? activeSelector;
    if (firstTagLane.holds(getHost().openFilePath)) {
      const waiting = laneTarget(requested);
      if (waiting !== undefined) {
        previewNewRule('live', waiting, write);
      }
      return;
    }
    const from = [requested, documentByKey, model, snapshot, currentContext, selectedEmbedKey, getHost().nodes];
    const kept = plannedRef.current;
    const same = kept !== undefined && kept.from.every((entry, index) => entry === from[index]);
    const where = same ? kept.where : plannedTarget(requested);
    plannedRef.current = { from, where };
    if (where !== undefined) {
      previewNewRule('live', where, write);
    }
  };
  // Each scan may be the one that shows the new tag: the writes that waited for it then go the
  // ordinary way, which finds the tag (and the rule in it, merging by selector) like any other.
  useEffect(() => {
    const filePath = getHost().openFilePath;
    const nodeKeys: string[] = [];
    for (const [key, embedDocument] of documentByKey) {
      const origin = embedDocument.source.origin;
      if (origin.kind === 'node' && origin.filePath === filePath) {
        nodeKeys.push(key);
      }
    }
    const outcome = firstTagLane.afterScan(filePath, nodeKeys);
    if (outcome.kind !== 'drain') {
      return;
    }
    assert(!firstTagLane.holds(filePath), 'useCreateRule: a drained lane is let go before its writes run');
    // The writes waited for THIS tag, so they go into it, whatever "Add custom styles in" shows
    // while it catches up with the new tag; the rule there is merged into by selector.
    const tagDocument = outcome.tagKey === undefined ? undefined : documentByKey.get(outcome.tagKey);
    const tagRegion = tagDocument?.regions[0];
    for (const batch of outcome.batches) {
      if (tagDocument === undefined || tagRegion === undefined) {
        void createRules(batch.writes, batch.selector);
        continue;
      }
      void writeNewRule(
        {
          embedDocument: tagDocument,
          region: tagRegion,
          embedContext: currentContext.embedAtContext,
          wrapper: currentContext.wrapper,
          bpMedia: contextBpMedia(),
          selector: batch.selector,
        },
        batch.writes,
      );
    }
    // Runs per scan, on purpose: createRules reads the render's own context and targets.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the scan is the trigger
  }, [documentByKey]);
  const blankTarget = () => {
    const embedDocument = blankStyleDocument(getNewStyleTagSettings());
    const region = embedDocument.regions[0];
    return region === undefined ? undefined : { embedDocument, region };
  };
  // What a rule that is about to be created does first: nothing, for any project that has a
  // style of its own.
  const firstStylesPlan = (requested: string): FirstStylesPlan => {
    const host = getHost();
    const tag = snapshot?.tag;
    const elementClasses = snapshot?.classes ?? [];
    // An undo of the first styles takes the class off the element while its chip stays picked. A rule for
    // that class would reach nothing, so the element is planned for as what it is again: its bare tag.
    const node = host.selectedId === undefined ? undefined : findNode(host.nodes, host.selectedId);
    const classGone = isAutoClassSelector(requested) && node !== undefined && !authoredClassTokens(node).includes(requested.trim().slice(1));
    const selector = classGone && elementClasses.length === 0 && tag !== undefined ? tag : requested;
    const bareTag = tag !== undefined && selector === tag && elementClasses.length === 0;
    const documents = [...documentByKey.values()];
    // Reading every rule of every source is the one costly step, and only a source made of
    // this mode's own rules can matter, so it is read only for a class-less tag with sources.
    const ruleSelectors = bareTag && documents.length > 0 ? rebuildRules(documents).flatMap((rule) => rule.selectors.map((info) => info.text)) : [];
    const taken = new Set<string>(elementClasses);
    walkNodes(host.nodes, (node) => {
      for (const name of authoredClassTokens(node)) {
        taken.add(name);
      }
    });
    for (const text of ruleSelectors) {
      if (isAutoClassSelector(text)) {
        taken.add(text.trim().slice(1));
      }
    }
    return planFirstStyles({
      selector,
      tag,
      elementClasses,
      sourceCount: documents.length,
      ruleSelectors,
      takenClasses: taken,
      filePath: host.openFilePath,
      createStyleTag: isCreateStyleTagKey(selectedEmbedKey) ? 'chosen' : 'not-chosen',
    });
  };
  // The stylesheet a new rule in the current context lands in. A query row names
  // its block's stylesheet, so that wins over the source dropdown's pick, which
  // still decides for Base and breakpoints (editorModel.ts placedQueryTarget).
  const newRuleTarget = () => {
    const embedContext = currentContext.embedAtContext;
    const chosen = embedWriteTarget({ model, selectedEmbedKey, documentByKey }, (rule) => contextKeyOf(rule) === (embedContext ?? ''));
    if (!embedContext) {
      return chosen;
    }
    return placedQueryTarget(chosen, documentByKey, { atContextKey: embedContext, wrapper: currentContext.wrapper, source: currentContext.source });
  };
  // A live write (a drag, typing) in a nested context where the pick has no rule
  // yet. Without it the canvas stood still until the commit: a live write only
  // ever updated a rule that already existed. The block gets the value now, the
  // same way the commit will write it, so the commit then finds it in place.
  const liveCreateInNestedQuery = (write: PropWrite): boolean => {
    const embedContext = currentContext.embedAtContext;
    const wrapper = currentContext.wrapper;
    if (wrapper === undefined || !embedContext || !activeSelector) {
      return false;
    }
    const where = newRuleTarget();
    if (!where) {
      return false;
    }
    const placed = createRuleInPlacedQuery(where.region, { atContextKey: embedContext, wrapper, selector: activeSelector }, write.prop, {
      value: write.value,
      important: write.important,
    });
    if (placed) {
      void writeEmbedDocument(where.embedDocument, true);
    }
    return placed;
  };
  return { createSelectedRule, liveCreateInNestedQuery, liveCreateRule, supersedeFirstTagWrite };
}

// Scaffold a just-typed query into the embed.
export function useEmptyContext(
  busyState: ReturnType<typeof useBusyState>,
  scanState: ReturnType<typeof useScanState>,
  pendingWrites: ReturnType<typeof usePendingWrites>,
  refreshDerivedHook: ReturnType<typeof useRefreshDerived>,
  elementTokens: ReturnType<typeof useElementTokens>,
  resolvedHook: ReturnType<typeof useResolved>,
) {
  const { setBusyBoth } = busyState;
  const { setStatus } = scanState;
  const { documentByKey, settleEmbedWrite } = pendingWrites;
  const { refreshDerived } = refreshDerivedHook;
  const { model } = elementTokens;
  const { selectedEmbedKey } = resolvedHook;

  // Add a just-typed query to the embed IMMEDIATELY as an empty block, so it persists and
  // reads back as a real context without waiting for the first property. `ctxKey` (wrap)
  // scaffolds a top-level `@query {}`; `path` (nest) scaffolds `selector { @query {} }`.
  // Targets the same embed createSelectedRule would; if there's no embed to write into
  // yet, it no-ops and the query stays a pending local context until the first edit.
  const writeEmptyContext = ({ path, contextKey }: { readonly path?: NestStep[]; readonly contextKey?: string }) => {
    const where = embedWriteTarget({ model, selectedEmbedKey, documentByKey }, undefined);
    // No embed here yet — keep it as a pending local context.
    if (!where) {
      return;
    }
    const { embedDocument, region } = where;
    void (async () => {
      setBusyBoth(true);
      setStatus('Adding query…'); // i18n-ignore: write-only status, never rendered.
      // try/finally so a throw while scaffolding the query block can't leave `busy` stuck
      // true — that would wrongly disable every add button (transforms, shadows, …).
      try {
        const ok = path ? ensureNestPath(region, path) : contextKey ? ensureQueryBlock(region, contextKey) : false;
        if (!ok) {
          setStatus('Couldn’t add the query.'); // i18n-ignore: write-only status, never rendered.
          return;
        }
        await refreshDerived();
        const result = await writeEmbedDocument(embedDocument);
        if (!settleEmbedWrite(embedDocument, result, 'rule')) {
          return;
        }
        setStatus('Query added.'); // i18n-ignore: write-only status, never rendered.
      } finally {
        setBusyBoth(false);
      }
    })();
  };
  return { writeEmptyContext };
}

// Add a query, and route a property write to its layer.
export function useAddQuery(
  selectionState: ReturnType<typeof useSelectionState>,
  nativeState: ReturnType<typeof useNativeState>,
  propEdits: ReturnType<typeof usePropEdits>,
  activeSelectorHook: ReturnType<typeof useActiveSelector>,
  selectorPick: ReturnType<typeof useSelectorPick>,
  typedSelector: ReturnType<typeof useTypedSelector>,
  nativeTarget: ReturnType<typeof useNativeTarget>,
  resolvedHook: ReturnType<typeof useResolved>,
  writeNewRuleHook: ReturnType<typeof useWriteNewRule>,
  createRule: ReturnType<typeof useCreateRule>,
  emptyContext: ReturnType<typeof useEmptyContext>,
) {
  const { setContext } = selectionState;
  const { nativeModel } = nativeState;
  const { onSetProp } = propEdits;
  const { activeSelector } = activeSelectorHook;
  const { setTypedContexts } = selectorPick;
  const { addTypedSelector } = typedSelector;
  const { canNative } = nativeTarget;
  const { nativeContextOk, resolved, selectedNativeIndex } = resolvedHook;
  const { ruleFor } = writeNewRuleHook;
  const { createSelectedRule, supersedeFirstTagWrite } = createRule;
  const { writeEmptyContext } = emptyContext;

  // Add a custom query (@media/@container/@supports) to the current selector from the
  // query dropdown's "Add query" form. `wrap` registers the query as a context and
  // switches to it — the first edit creates a new `@query { selector { … } }` block;
  // `nest` reuses the typed nesting path so the edit writes `selector { @query { … } }`
  // inside the selector's own rule. A bare `(…)` / condition defaults to `@media`.
  const onAddQuery = (raw: string, mode: 'wrap' | 'nest') => {
    const trimmed = raw.trim();
    if (!trimmed) {
      return;
    }
    const query = asQuery(trimmed);
    if (mode === 'nest' && activeSelector) {
      const nestedInput = `${activeSelector} { ${query} }`;
      addTypedSelector(nestedInput, PLACEMENT_END);
      // Scaffold the empty nested query block (`selector { @query {} }`) into the embed
      // now, so the query persists without waiting for the first property.
      const parsed = parseNestedInput(nestedInput);
      if (parsed && parsed.path.length) {
        writeEmptyContext({ path: parsed.path });
      }
      return;
    }
    setTypedContexts((previous) => (previous.includes(query) ? previous : [...previous, query]));
    setContext(query);
    // Scaffold the empty top-level query block (`@query {}`) into the embed now.
    writeEmptyContext({ contextKey: query });
  };
  // Write a property to the embed for the picked selector — its existing rule, or a
  // new one. Also the fallback target when a native value won't apply.
  const writeEmbedProp = (write: PropWrite) => {
    const rule = ruleFor(write.prop);
    if (rule === undefined) {
      return createSelectedRule(write);
    }
    supersedeFirstTagWrite(write.prop);
    return onSetProp(rule, write.prop, write.value, write.important);
  };

  // Native edits go to the picked class style. Webflow accepts nearly any
  // property/value (storing unsupported ones as custom properties), so "regular"
  // and "custom property" are one call; we verify it actually applied and, if not,
  // move the property to custom code (an embed) — the try-native-else-custom-code chain.
  const nativeHandle = () => (nativeModel && selectedNativeIndex !== undefined ? nativeModel.styles[selectedNativeIndex]?.style : undefined);
  // Where a property's edit goes: the layer that currently holds its editable
  // value (native when the class sets it, the picked embed when it fell back);
  // a brand-new property defaults to native-first when the selection allows it.
  const propLayer = (prop: string): SourceKey => {
    // Transitions have no native Designer API — always write them to the embed.
    if (EMBED_ONLY_PROPS.has(prop)) {
      return 'embed';
    }
    // A custom query can't be written natively — always target the embed there.
    if (!nativeContextOk) {
      return 'embed';
    }
    const resolvedProp = resolved?.props.get(prop);
    const origin = resolvedProp?.source === 'selected' ? resolvedProp.selectedOrigin : undefined;
    // The style attribute is not a layer: its own writes never come here
    // (useInlineTarget.ts), and anything else picks a layer as for a new property.
    if (origin === 'embed' || origin === 'native') {
      return origin;
    }
    return canNative ? 'native' : 'embed';
  };
  return { nativeHandle, onAddQuery, propLayer, supersedeFirstTagWrite, writeEmbedProp };
}

// Native write attempts, and clearing a coerced value after a failed one.
export function useNativeAttempt(
  editorRefs: ReturnType<typeof useEditorRefs>,
  busyState: ReturnType<typeof useBusyState>,
  scanState: ReturnType<typeof useScanState>,
  selectionState: ReturnType<typeof useSelectionState>,
  styleContextsHook: ReturnType<typeof useStyleContexts>,
  nativeOps: ReturnType<typeof useNativeOps>,
) {
  const { selectedRef } = editorRefs;
  const { setBusyBoth } = busyState;
  const { setStatus } = scanState;
  const { stateKey } = selectionState;
  const { currentContext } = styleContextsHook;
  const { nativeWriteTargetAt } = nativeOps;

  // Webflow's native API rejects hsl()/hsla(), so a value on its way THERE is
  // normalized to rgb. Only there: this used to run on every write, which meant
  // CSS written to a file or an embed — everything, in this app, where native
  // styling is not available at all — could never come out as `hsl(…)`. Picking
  // HSL in the color picker changed the numbers on screen and left `rgb(224, 4,
  // 4)` in the file, because the notation was converted back out on the way
  // past.
  // Run one native write attempt with the panel busy. The busy flag disables every
  // control — it must always clear, even if the Designer call hangs or throws, or the
  // panel freezes. A throw is a failed attempt, with its message as the reason.
  const attemptNative = async (status: string, attempt: () => Promise<NativeAttempt>): Promise<NativeAttempt> => {
    try {
      setBusyBoth(true);
      setStatus(status);
      return await attempt();
    } catch (error: unknown) {
      return { applied: false, reason: error instanceof Error ? error.message : String(error) };
    } finally {
      setBusyBoth(false);
    }
  };
  // The failed native write may have left a COERCED value on the class — Webflow stores
  // an unparseable calc()/function as `0` rather than nothing — which would shadow the
  // embed value about to be written (e.g. width stuck at 0px). Clear it first so only
  // the embed declaration applies. Best-effort: a no-op when Webflow stored nothing
  // (the common drop case).
  const clearCoercedNative = async (index: number, prop: string) => {
    try {
      setBusyBoth(true);
      await removeNativePropertyAt(selectedRef.current, nativeWriteTargetAt(index), [prop], optionsFor(currentContext, stateKey));
    } catch {
      /* best-effort cleanup */
    } finally {
      setBusyBoth(false);
    }
  };
  return { attemptNative, clearCoercedNative };
}

// Set a property natively, falling back to an embed.
export function useNativeSet(
  editorRefs: ReturnType<typeof useEditorRefs>,
  scanState: ReturnType<typeof useScanState>,
  selectionState: ReturnType<typeof useSelectionState>,
  styleContextsHook: ReturnType<typeof useStyleContexts>,
  nativeRefresh: ReturnType<typeof useNativeRefresh>,
  nativeOps: ReturnType<typeof useNativeOps>,
  addQuery: ReturnType<typeof useAddQuery>,
  nativeAttempt: ReturnType<typeof useNativeAttempt>,
) {
  const translate = useTranslate();
  const { selectedRef } = editorRefs;
  const { setNativeFallback, setStatus } = scanState;
  const { stateKey } = selectionState;
  const { currentContext } = styleContextsHook;
  const { refreshNative } = nativeRefresh;
  const { nativeWriteTargetAt, runNativeOp } = nativeOps;
  const { writeEmbedProp } = addQuery;
  const { attemptNative, clearCoercedNative } = nativeAttempt;

  // Settles once the native write (or its embed fallback's start) and the refresh are done.
  const nativeSetOrFallback = (index: number, write: PropWrite): Promise<unknown> => {
    const { prop } = write;
    const value = hslaToRgba(write.value);
    return runNativeOp(async () => {
      setNativeFallback(undefined); // clear any prior fallback notice as this edit begins
      const { applied, reason } = await attemptNative('Saving…', async () => {
        const result = await applyNativePropertyAt(selectedRef.current, nativeWriteTargetAt(index), prop, value, optionsFor(currentContext, stateKey));
        return { applied: result.applied, reason: result.error ?? '' };
      });
      if (applied) {
        await refreshNative();
        setStatus('Saved to Webflow class style.'); // i18n-ignore: write-only status, never rendered.
        return;
      }
      await clearCoercedNative(index, prop);
      setStatus(`Couldn’t set ${prop} as a Webflow style${reason ? ` (${reason})` : ''}` + ' — moving it to an embed.');
      // The status line isn't rendered, so surface the reason inline — otherwise the
      // fall-through to an embed is invisible and looks like "it always writes code".
      setNativeFallback(
        reason ? translate('styleModel.embed.hook.nativeApplyFailedReason', { prop, reason }) : translate('styleModel.embed.hook.nativeApplyFailed', { prop }),
      );
      void writeEmbedProp({ ...write, value });
    });
  };
  return { nativeSetOrFallback };
}

// Create a class natively, recovering when it already exists.
export function useCreateNativeClass(
  editorRefs: ReturnType<typeof useEditorRefs>,
  selectionState: ReturnType<typeof useSelectionState>,
  nativeState: ReturnType<typeof useNativeState>,
  styleContextsHook: ReturnType<typeof useStyleContexts>,
  nativeRefresh: ReturnType<typeof useNativeRefresh>,
  nativeOps: ReturnType<typeof useNativeOps>,
) {
  const { selectedRef } = editorRefs;
  const { stateKey } = selectionState;
  const { nativeModelRef } = nativeState;
  const { currentContext } = styleContextsHook;
  const { refreshNative } = nativeRefresh;
  const { nativeWriteTargetAt } = nativeOps;

  const createNativeClass = async (className: string, write: PropWrite): Promise<NativeAttempt> => {
    const options = optionsFor(currentContext, stateKey);
    const result = await applyNativeToNewBaseClass(selectedRef.current, className, write.prop, write.value, options);
    const reason = result.error ?? '';
    // The class already exists — almost always because the edit landed before the
    // native scan finished, so we didn't yet know `.className` was a real Webflow
    // class (nativeIndex was undefined → it looked creatable). Recover by re-reading and
    // writing to the existing base class instead of wrongly spilling into an embed.
    if (result.applied || !/duplicate/i.test(reason)) {
      return { applied: result.applied, created: result.applied, reason };
    }
    await refreshNative();
    const baseIndex = nativeModelRef.current?.styles.findIndex((entry) => !entry.isCombo && entry.namePath.length === 1 && entry.className === className) ?? -1;
    if (baseIndex < 0) {
      return { applied: false, created: false, reason };
    }
    const retry = await applyNativePropertyAt(selectedRef.current, nativeWriteTargetAt(baseIndex), write.prop, write.value, options);
    return { applied: retry.applied, created: false, reason: retry.error ?? '' };
  };
  return { createNativeClass };
}

// Create a class natively for its first property, falling back to an embed.
export function useNativeCreate(
  scanState: ReturnType<typeof useScanState>,
  nativeRefresh: ReturnType<typeof useNativeRefresh>,
  nativeOps: ReturnType<typeof useNativeOps>,
  addQuery: ReturnType<typeof useAddQuery>,
  nativeAttempt: ReturnType<typeof useNativeAttempt>,
  createNativeClassHook: ReturnType<typeof useCreateNativeClass>,
) {
  const translate = useTranslate();
  const { setNativeFallback, setStatus } = scanState;
  const { refreshNative } = nativeRefresh;
  const { runNativeOp } = nativeOps;
  const { writeEmbedProp } = addQuery;
  const { attemptNative } = nativeAttempt;
  const { createNativeClass } = createNativeClassHook;

  // First edit on a class that has no base Style yet: create the base class in
  // Webflow, write the property, then refresh (subsequent edits use the normal
  // native path once the style resolves). Falls back to an embed if creation fails.
  const nativeCreateAndSet = (className: string, write: PropWrite): Promise<unknown> => {
    const value = hslaToRgba(write.value); // see nativeSetOrFallback
    return runNativeOp(async () => {
      setNativeFallback(undefined);
      const { applied, created, reason } = await attemptNative('Creating Webflow class…', async () => createNativeClass(className, { ...write, value }));
      if (applied) {
        await refreshNative();
        setStatus(created ? `Created Webflow class .${className}.` : 'Saved to Webflow class style.'); // i18n-ignore: write-only status, never rendered.
        return;
      }
      setStatus(`Couldn’t create .${className} as a Webflow class${reason ? ` (${reason})` : ''}` + ' — moving it to an embed.');
      setNativeFallback(
        reason
          ? translate('styleModel.embed.hook.nativeCreateFailedReason', { className, reason })
          : translate('styleModel.embed.hook.nativeCreateFailed', { className }),
      );
      void writeEmbedProp({ ...write, value });
    });
  };
  return { nativeCreateAndSet };
}

// Pick a default target for a first edit with no chip selected.
export function useAutoSelect(
  nativeState: ReturnType<typeof useNativeState>,
  elementTokens: ReturnType<typeof useElementTokens>,
  selectorPick: ReturnType<typeof useSelectorPick>,
) {
  const { nativeModelRef } = nativeState;
  const { snapshot } = elementTokens;
  const { selectActiveSelector } = selectorPick;

  // First edit with no chip selected: pick a default target — the element's first
  // applied Webflow class (edit it natively), else its tag (edit it in an embed) —
  // select it for the UI and return the route to write THIS edit to (state won't
  // update in time). Undefined → nothing to style.
  const autoSelectForEdit = (): { native: number } | { embedSelector: string } | undefined => {
    const styles = nativeModelRef.current?.styles ?? [];
    const baseIndex = styles.findIndex((style) => style.applied);
    const base = styles[baseIndex];
    if (base) {
      selectActiveSelector(`.${base.className}`);
      return { native: baseIndex };
    }
    const tag = snapshot?.tag;
    if (tag) {
      selectActiveSelector(tag);
      return { embedSelector: tag };
    }
    return undefined;
  };
  return { autoSelectForEdit };
}
