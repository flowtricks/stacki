// Where an edit lands and what it resolves to: the embed and style contexts,
// the native target, a component's own source, the resolved properties, the
// selector chips and changing context (EmbedEditor.tsx).

import { useTranslate } from '../../../lib/i18n/useTranslate';
import { chipStyleOf, inlineActiveOf, inlineResolveInput, inlineTargetOf, type InlineState } from './useInlineTarget';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  contextKeyOf,
  resolveStyle,
  selectorKey,
  selectorsMatch,
  type ContextInfo,
  type ContextKey,
  type MatchedSelector,
  type SourceKey,
  type StyleContext,
} from '../model/resolved';
import { breakpointForAtContext, breakpointTier, buildStyleContexts, nativeContribsFor, nativeHasValues, selectedNativeIndexFor } from '../model/nativeStyles';
import { listAtRuleBlocks } from '../model/css';
import {
  contextKeysWithStyles,
  indexPlacedContexts,
  indexQuerySelectors,
  modelForContext,
  nestedQueryOfKey,
  placedContextKey,
  ruleContextKey,
  ruleSourcedContextKey,
  sourcedContextKey,
  splitSourcedKey,
} from '../model/queryWrapper';
import { reachOfWrapper, wrapperOnLayer, type WrapperReach } from '../model/queryReach';
import { canvasWidthForQuery } from '../model/queryWidth';
import { baseCanvasTarget } from '../model/baseWidth';
import { followedContextKey } from '../model/followWidth';
import { resolveActiveQuery } from '../model/activeQuery';
import { followBreakpoint } from './followBreakpoint';
import { useProjectBreakpoints } from '../../../ipc/useProjectBreakpoints';
import { usePinnedSource } from './usePinnedSource';
import { pinnedWriteSource } from '../model/pinnedLocation';
import { followRetargetKey, useCanvasWidthPx, useFollowMode, useFollowToggleHandler, type FollowMode } from './contextFollow';
import { followTransition, rowPlacement, type RowPlacement } from './followTransition';
import { assert } from '../../../../shared/core/assert';
import { isGlobalSelector, type MatchTarget } from '../model/selectors';
import { selectedInstanceMarkup, selectedInstanceMarkupPending, selectedInstanceScope } from '../model/webflowElement';
import { rememberChipProvenance, rememberedGreenChips } from '../model/chipProvenanceMemory';
import { componentSource, componentSourcePending } from '../model/componentSourceCache';
import { applyCascadeTruth } from '../model/cascadeTruth';
import { useCascadeTruth } from '../model/computedStyle';
import { useComponentSourceTick } from './useComponentSourceTick';
import { nativeStylingAvailable, rebuildRules } from '../model/webflow';
import { indexQueriesByClass, orderContexts, relativeContexts, relativesOf } from '../model/contextOrder';
import { getHost, onHostChange } from '../model/host';
import { instanceSourceKey, type InstanceStyleDocument } from '../model/instanceClasses';
import { followSource, selectorHomeKey } from '../model/selectorHome';
import { CREATE_STYLE_TAG_KEY, chosenFileSourceKey, defaultStyleTarget, defaultTargetKey, type StyleTagFact } from '../model/newStyleTarget';
import { getNewStyleLocations, newStyleFileOf, onNewStyleLocations, openStyleScope } from '../model/newStyleTagSettings';
import { styleTagScopeOf } from '../../../../shared/properties/newStyleTag';
import { styleBlockFileSupported } from '../model/firstStyleBlock';
import { contextAfterDevice, deviceTargetOf } from '../model/deviceContext';
import { EMPTY_RULE_MODEL } from './EditorBasics';
import { chipsFor, pseudoLayerChips, readPanelLayer, styledSelectorsFor, usePanelLayer, usePseudoTarget } from './editorModel';
import { useEditorRefs, useScanState, useSelectionState, useNativeState, usePendingWrites } from './useEditorFoundation';
import { useElementTokens } from './useEditorRuleEdits';
import { useTokenDefault, useActiveSelector, useSelectorPick, useSourceDocument, useContextKeys } from './useEditorElement';

// The queries the source file holds and the ones styling the element.
export function useEmbedContexts(
  selectionState: ReturnType<typeof useSelectionState>,
  elementTokens: ReturnType<typeof useElementTokens>,
  sourceDocumentHook: ReturnType<typeof useSourceDocument>,
  contextKeys: ReturnType<typeof useContextKeys>,
) {
  const { context } = selectionState;
  const { model } = elementTokens;
  const { sourceDocument } = sourceDocumentHook;
  const { allContextKeys } = contextKeys;
  const layer = usePanelLayer();

  // Embed queries where THIS element actually has styles — so custom @media /
  // @container (and up-breakpoints) only appear in the dropdown when used. The
  // current context is kept so viewing an empty query doesn't hide itself.
  // The at-contexts the file being written into holds — the component's own
  // queries, as opposed to ones reaching this element from a page stylesheet.
  const sourceContexts = useMemo(() => {
    const set = new Set<string>();
    if (sourceDocument) {
      for (const region of sourceDocument.regions) {
        for (const block of listAtRuleBlocks(region)) {
          set.add(sourcedContextKey(placedContextKey(block.atContext.join(' › '), block.placement), sourceDocument.source.key));
        }
      }
    }
    return set;
  }, [sourceDocument]);
  const styledEmbedContexts = useMemo(() => {
    const set = new Set<string>();
    // Keyed by where each rule's query is written (model/queryWrapper.ts), so a
    // nested block the element has styles in names that block, not the query.
    if (model) {
      const known = new Set(allContextKeys);
      for (const key of contextKeysWithStyles(model, layer)) {
        if (known.has(key)) {
          set.add(key);
        }
      }
    }
    if (context) {
      set.add(context);
    }
    // …plus the queries the file being written into already uses. Those are
    // offered for any element in it: the dropdown is how you get INTO a query
    // to write the first rule there, so hiding a query until something is
    // already in it is a door that only opens from the far side.
    for (const key of sourceContexts) {
      set.add(key);
    }
    return set;
  }, [model, allContextKeys, context, sourceContexts, layer]);
  return { sourceContexts, styledEmbedContexts };
}

// The unified context list and the current context.
export function useStyleContexts(
  selectionState: ReturnType<typeof useSelectionState>,
  nativeState: ReturnType<typeof useNativeState>,
  contextKeys: ReturnType<typeof useContextKeys>,
  embedContexts: ReturnType<typeof useEmbedContexts>,
  wrapperReachHook: ReturnType<typeof useWrapperReach>,
  inlineState: InlineState,
  elementTokens: ReturnType<typeof useElementTokens>,
) {
  const translate = useTranslate();
  const { context, setContext } = selectionState;
  const { nativeModel } = nativeState;
  const { allContextKeys } = contextKeys;
  const { sourceContexts, styledEmbedContexts } = embedContexts;
  const { reachOf, reachPending } = wrapperReachHook;

  // The unified context list: Base + the breakpoints/queries that are written
  // somewhere (never a preset nobody authored). Drives the dropdown and which
  // breakpoint native reads/writes target.
  const styleContexts = useMemo<StyleContext[]>(() => {
    // A query nested inside a rule is listed only where it can reach the element
    // (model/queryReach.ts): undecided ones stay, misses go.
    const list = buildStyleContexts(allContextKeys, nativeModel, styledEmbedContexts, sourceContexts, translate).filter(
      (entry) => reachOf(entry.key).kind !== 'misses',
    );
    // The list is the element's own: a query the previous element was in is NOT re-listed here
    // (an earlier version did, which kept the panel on a component's `>= 64rem` after the selection
    // left that component). The query is checked against this list once the element settles
    // (useContextChange, model/activeQuery.ts).
    return list;
  }, [allContextKeys, nativeModel, styledEmbedContexts, sourceContexts, reachOf, translate]);
  // The "Inline styles" target and a query never go together: a style attribute applies at every width, so a
  // value set there while a query showed would look like that query's and apply everywhere. Whatever put a query
  // here (following the canvas, a new selection's own query, the attribute becoming the target again on
  // reselection or by default in Design mode), the target is Base. Corrected while rendering, so React renders
  // again before an effect or a frame sees both. A person asking for a query leaves the attribute first
  // (useContextChange onContextChange, useInlineCard onAddQuery), so their pick is not undone here.
  const inlineActive = inlineActiveOf(inlineState, elementTokens.snapshot);
  const targetKey = inlineActive ? '' : context;
  if (targetKey !== context) {
    setContext(targetKey);
  }
  const currentContext = useMemo<StyleContext>(
    () =>
      styleContexts.find((entry) => entry.key === targetKey) ??
      // A typed query, once written, is listed under its stylesheet: the typed key
      // names no stylesheet, so it is the written row's place that matches.
      styleContexts.find((entry) => splitSourcedKey(targetKey).source === undefined && entry.key !== '' && splitSourcedKey(entry.key).placed === targetKey) ??
      styleContexts[0] ?? { key: '', label: translate('styleModel.breakpoint.main'), breakpoint: 'main', embedAtContext: '' },
    [styleContexts, targetKey, translate],
  );
  useEffect(() => {
    if (currentContext.key !== context && currentContext.key !== '' && splitSourcedKey(currentContext.key).placed === context) {
      // The typed query was written: follow it to its row, which names the stylesheet.
      setContext(currentContext.key);
    }
  }, [currentContext, context, setContext]);
  // Where a canvas width is known the panel owns its target: following moves it with the width, and
  // holding leaves it exactly where the person put it, through every width and device change (a held
  // breakpoint must not fall back to Base on Desktop). The Desktop-returns-to-Base rule is only for a
  // panel with no canvas width to follow or hold against.
  const canvasWidthKnown = useCanvasWidthPx() !== undefined;
  const followsCanvas = canvasWidthKnown;
  useDesktopReturnsToBase({ currentContext, followsCanvas }, setContext);
  // The selection moved somewhere the chosen nested query cannot reach: writing
  // there would do nothing, so the panel goes back to Base.
  const contextReach = reachOf(context).kind;
  useEffect(() => {
    if (contextReach === 'misses') {
      setContext('');
    }
  }, [contextReach, setContext]);
  return { currentContext, inlineActive, styleContexts, reachPending };
}

/**
 * Whether each nested query's wrapper reaches the selected element: the element
 * is the wrapper or sits inside it (model/queryReach.ts). Worked out against the
 * match target each time the element's model is rebuilt, which is also when the
 * target changes. Until an answer for the current target lands, every wrapper is
 * undecided, and undecided rows are shown.
 */
export function useWrapperReach(
  editorRefs: ReturnType<typeof useEditorRefs>,
  elementTokens: ReturnType<typeof useElementTokens>,
  contextKeys: ReturnType<typeof useContextKeys>,
) {
  const { selectedRef, targetRef } = editorRefs;
  const { model } = elementTokens;
  const { allContextKeys } = contextKeys;
  const layer = usePanelLayer();
  const wrappers = useMemo(() => {
    const set = new Set<string>();
    for (const key of allContextKeys) {
      const nested = nestedQueryOfKey(key);
      if (nested !== undefined) {
        set.add(nested.wrapper);
      }
    }
    return [...set].sort();
  }, [allContextKeys]);
  const wrappersKey = wrappers.join('\u0000');
  const [answers, setAnswers] = useState<{ readonly target: MatchTarget | undefined; readonly reach: ReadonlyMap<string, WrapperReach> }>({
    target: undefined,
    reach: new Map(),
  });
  useEffect(() => {
    // No element selected: a typed selector may be styled anywhere, so nothing is hidden.
    const target = selectedRef.current ? targetRef.current : undefined;
    let cancelled = false;
    void (async () => {
      const reach = new Map<string, WrapperReach>();
      for (const wrapper of wrappers) {
        reach.set(wrapper, await reachOfWrapper(wrapper, target));
      }
      if (!cancelled) {
        setAnswers({ target, reach });
      }
    })();
    return () => {
      cancelled = true;
    };
    // `model` is the trigger: a new target is set just before its model lands.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- wrappersKey stands for wrappers
  }, [model, wrappersKey, selectedRef, targetRef]);
  const reachOf = useCallback(
    (key: ContextKey): WrapperReach => {
      const nested = nestedQueryOfKey(key);
      if (nested === undefined) {
        return { kind: 'reaches' };
      }
      if (!wrapperOnLayer(nested.wrapper, layer)) {
        return { kind: 'misses' };
      }
      const target = selectedRef.current ? targetRef.current : undefined;
      if (answers.target !== target) {
        return { kind: 'unknown' };
      }
      return answers.reach.get(nested.wrapper) ?? { kind: 'unknown' };
    },
    [answers, layer, selectedRef, targetRef],
  );
  // The answers are for another element than the one selected: nested rows are undecided and shown, and
  // would then be dropped, so the list is not yet the one to draw.
  const reachPending = wrappers.length > 0 && answers.target !== (selectedRef.current ? targetRef.current : undefined);
  return { reachOf, reachPending };
}

// Switching the canvas to desktop takes an `@media` context back to Base
// (model/deviceContext.ts says why and which contexts stay). It reacts to the
// host's device CHANGING to desktop: pressing Desktop while already on it is no
// switch, and so changes nothing.
function useDesktopReturnsToBase(
  { currentContext, followsCanvas }: { readonly currentContext: StyleContext; readonly followsCanvas: boolean },
  setContext: (context: ContextKey) => void,
): void {
  const followsCanvasRef = useRef(followsCanvas);
  followsCanvasRef.current = followsCanvas;
  // Read through a ref so the subscription is made once, not on every context change.
  const currentContextRef = useRef(currentContext);
  currentContextRef.current = currentContext;
  useEffect(() => {
    let deviceLast = getHost().device;
    return onHostChange(() => {
      const device = getHost().device;
      if (device === deviceLast) {
        return;
      }
      deviceLast = device;
      if (followsCanvasRef.current) {
        return;
      }
      const next = contextAfterDevice(currentContextRef.current, deviceTargetOf(device));
      switch (next.kind) {
        case 'base':
          setContext('');
          return;
        case 'keep':
          return;
        default: {
          const exhaustive: never = next;
          return exhaustive;
        }
      }
    });
  }, [setContext]);
}

// Which native class style the pick maps to, and the embeds that could style it.
export function useNativeTarget(
  selectionState: ReturnType<typeof useSelectionState>,
  nativeState: ReturnType<typeof useNativeState>,
  pendingWrites: ReturnType<typeof usePendingWrites>,
  styleContextsHook: ReturnType<typeof useStyleContexts>,
) {
  const { selectedTokens } = selectionState;
  const { currentContext } = styleContextsHook;
  const { nativeModel, sourceSelection } = nativeState;
  const { documentByKey } = pendingWrites;

  // Which native class style the picked class tokens map to (if any), whether the
  // Native layer is available, and the layer actually in effect (Native falls back
  // to Embed for the tag / attributes / complex selectors that have no class Style).
  const nativeIndex = useMemo(() => selectedNativeIndexFor(nativeModel, selectedTokens), [nativeModel, selectedTokens]);
  const nativeAvailable = nativeIndex !== undefined;
  // A single class with no class Style yet (e.g. one that exists only as a combo,
  // like `is-2`) can still be edited natively — we create its base class on the
  // first edit. `creatableClass` is that class's display name.
  const creatableClass = useMemo<string | undefined>(() => {
    if (nativeIndex !== undefined || selectedTokens.length !== 1) {
      return undefined;
    }
    const token = selectedTokens[0] ?? '';
    return token.startsWith('class:') ? token.slice('class:'.length) : undefined;
  }, [nativeIndex, selectedTokens]);
  // …but only when a native styling system exists. Without one (a plain CSS
  // project) every property is authored into the stylesheet instead, or the
  // first edit on an unstyled class would route to a native write that cannot
  // happen and fail silently.
  const canNative = nativeStylingAvailable() && (nativeAvailable || creatableClass !== undefined);

  // Every embed that could style this element, in page/cascade order — later embeds
  // win (their CSS is injected after Webflow's stylesheet and after earlier embeds).
  const embedList = useMemo(() => [...documentByKey.values()].sort((left, right) => left.source.order - right.source.order), [documentByKey]);

  // The dropdown picks the fallback embed only — Webflow is never a choice. Styles
  // always try to apply natively first; whatever the class can't take natively
  // lands in the selected embed. The user's pick (sourceSel) overrides the default
  // (first embed in page order) and persists across element switches.
  const sourceKeys = useMemo(() => embedList.map((embedDocument) => embedDocument.source.key), [embedList]);
  // The open file's own `<style>` tags decide where a selector with no rules goes (newStyleTarget.ts):
  // the first usable tag, or, with none in the file, the virtual "Create <style>" entry.
  const locations = useSyncExternalStore(onNewStyleLocations, getNewStyleLocations);
  const scope = openStyleScope();
  const newStyleTag = locations[scope].tag;
  const openFile = getHost().openFilePath;
  const canAddTag = styleBlockFileSupported(openFile) && getHost().addStyleBlock !== undefined;
  const styleTags = useMemo(
    () =>
      embedList.flatMap((embedDocument): StyleTagFact[] => {
        const { origin, styleTag } = embedDocument.source;
        const own = origin.kind === 'node' && origin.filePath === openFile && styleTag !== undefined;
        return own ? [{ key: embedDocument.source.key, scope: styleTag.scope, variables: styleTag.variables, order: embedDocument.source.order }] : [];
      }),
    [embedList, openFile],
  );
  const fileCanHoldTag = canAddTag ? 'yes' : 'no';
  // A scope that chose a stylesheet sends new styles there, while that file is among the project's (Settings → New style locations).
  const chosenFileKey = chosenFileSourceKey(
    embedList.map((embedDocument) => ({ key: embedDocument.source.key, label: embedDocument.source.label, originKind: embedDocument.source.origin.kind })),
    newStyleFileOf(
      scope,
      getHost().files.map((file) => file.rel),
    ),
  );
  const defaultTarget = defaultStyleTarget({
    tags: styleTags,
    preferredScope: styleTagScopeOf(newStyleTag.attributes),
    fileCanHoldTag,
    ...(chosenFileKey === undefined ? {} : { chosenFileKey }),
  });
  const createOffered = defaultTarget.kind === 'create';
  const defaultKey = defaultTargetKey(defaultTarget);
  // The source dropdown only picks where NEW styles are created — it does not scope
  // which existing rule is editable. So it just tracks the user's pick, defaulting to
  // the first embed in page order.
  // The virtual entry is a choice only while the file has no tag; the fallback is the first real source.
  const picked = sourceSelection === CREATE_STYLE_TAG_KEY ? (createOffered ? sourceSelection : undefined) : sourceSelection;
  const automaticSourceSelection =
    picked && (picked === CREATE_STYLE_TAG_KEY || sourceKeys.includes(picked)) ? picked : (sourceKeys[0] ?? (createOffered ? CREATE_STYLE_TAG_KEY : ''));
  // A pinned location takes the automatic choice's place while it can hold this selection's styles;
  // where it cannot, the automatic choice stands and the location button says why (usePinnedSource.ts).
  const pinnedSource = usePinnedSource(embedList, currentContext.source);
  const effectiveSourceSelection = pinnedWriteSource(pinnedSource.resolution, automaticSourceSelection);
  return {
    canNative,
    chosenFileKey,
    creatableClass,
    createOffered,
    defaultKey,
    automaticSourceSelection,
    effectiveSourceSelection,
    embedList,
    nativeIndex,
    pinnedSource,
  };
}

// Point the style source at an open component's own embed.
export function useComponentSource(
  scanState: ReturnType<typeof useScanState>,
  nativeState: ReturnType<typeof useNativeState>,
  nativeTarget: ReturnType<typeof useNativeTarget>,
) {
  const { scan } = scanState;
  const { pageSourceRef, previousInComponentRef, setSourceSelection, sourceSelectionRef, wantCompSourceRef } = nativeState;
  const { chosenFileKey, embedList } = nativeTarget;

  // Open a component → point the source at that component's own embed; close it →
  // restore the page pick. The switch is in-memory only (persistence stays the page
  // pick). Component embeds stream in after the page tree, so a pending switch waits
  // for the component embed to appear rather than firing once on the transition.
  //
  // The open component's own blocks are the node sources marked as a component's:
  // a node source is one only while a component file is open. Pinning follows
  // them too, not just the scan's flag, so a component drilled into from a page
  // defaults to its own <style> rather than whichever source sorts first.
  const ownKey = embedList.find((embedDocument) => embedDocument.source.fromComponent && embedDocument.source.origin.kind === 'node')?.source.key;
  const inComponentContext = (scan?.inComponentContext ?? false) || ownKey !== undefined;
  useEffect(() => {
    // A component that chose a stylesheet keeps new styles there instead of in its own `<style>` tag.
    const componentSourceKey = chosenFileKey ?? ownKey ?? embedList.find((embedDocument) => embedDocument.source.fromComponent)?.source.key;
    if (inComponentContext !== previousInComponentRef.current) {
      previousInComponentRef.current = inComponentContext;
      if (inComponentContext) {
        // Stash the page pick to restore on exit.
        pageSourceRef.current = sourceSelectionRef.current;
        wantCompSourceRef.current = true;
      } else {
        wantCompSourceRef.current = false;
        setSourceSelection(pageSourceRef.current);
      }
    }
    // Fulfill a pending switch once the open component's embed has loaded.
    if (inComponentContext && wantCompSourceRef.current && componentSourceKey) {
      wantCompSourceRef.current = false;
      setSourceSelection(componentSourceKey);
    }
  }, [inComponentContext, chosenFileKey, embedList, ownKey, pageSourceRef, previousInComponentRef, setSourceSelection, sourceSelectionRef, wantCompSourceRef]);
  return { inComponentContext };
}

// The layer edits go to, and the resolved style for the pick.
export function useResolved(
  selectionState: ReturnType<typeof useSelectionState>,
  nativeState: ReturnType<typeof useNativeState>,
  elementTokens: ReturnType<typeof useElementTokens>,
  tokenDefault: ReturnType<typeof useTokenDefault>,
  activeSelectorHook: ReturnType<typeof useActiveSelector>,
  styleContextsHook: ReturnType<typeof useStyleContexts>,
  nativeTarget: ReturnType<typeof useNativeTarget>,
  componentSource: ReturnType<typeof useComponentSource>,
  inlineState: InlineState,
) {
  const { stateKey } = selectionState;
  const { nativeModel, setSourceSelection, sourceSelectionRef } = nativeState;
  const { instanceClasses, model } = elementTokens;
  const { elementIdentity } = tokenDefault;
  const { activeSelector } = activeSelectorHook;
  const { currentContext } = styleContextsHook;
  const { canNative, defaultKey, effectiveSourceSelection, embedList, nativeIndex } = nativeTarget;
  const { inComponentContext } = componentSource;

  // Webflow's native style system only supports its own breakpoints (Base/Tablet/…)
  // and interaction states — NOT a custom `@media`/`@container` the user added (those
  // have no `breakpoint`). Editing in a custom query must go to the embed, or the
  // native write silently lands on Base instead of the query.
  const nativeContextOk = currentContext.breakpoint !== undefined;
  // Native is the primary layer whenever the selection can carry a class Style AND the
  // context is native-capable; otherwise (tag / attribute / complex selector, or a
  // custom query) the embed is the only target.
  // A pseudo-element's box has no class Style: on its row the embed is the only target.
  const pseudoLayer = usePseudoTarget();
  const nativeTargetOk = canNative && nativeContextOk && pseudoLayer === undefined;
  const effectiveSource: SourceKey = nativeTargetOk ? 'native' : 'embed';
  // The chosen embed: always the fallback target, and the editable layer for props
  // the native class doesn't set.
  const selectedEmbedKey = effectiveSourceSelection || undefined;
  const selectedNativeIndex = nativeTargetOk ? nativeIndex : undefined;

  // Native contributions for the current context + state, folded into the model.
  const nativeContribs = useMemo(() => nativeContribsFor(nativeModel, currentContext, stateKey), [nativeModel, currentContext, stateKey]);
  // The style attribute, above every rule; selected when its chip is the target.
  // An instance's style is read from its component file once held: the tick says it landed.
  const componentSourceTick = useComponentSourceTick();
  const { snapshot } = elementTokens;
  const inlineStyle = chipStyleOf(inlineState, snapshot);
  const inlineActive = inlineTargetOf(inlineState, inlineStyle).active;
  const { branchKey } = inlineState;
  // Read afresh each render (the component file may have landed, componentSourceTick);
  // kept as one object while it says the same, so the resolved style is not redone.
  const inlineNow = inlineResolveInput({ style: inlineStyle, active: inlineActive, branchKey });
  const inlineKey = `${componentSourceTick}:${inlineNow === undefined ? '' : JSON.stringify(inlineNow)}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- inlineKey stands for inlineNow's contents
  const inline = useMemo(() => inlineNow, [inlineKey]);

  const ranked = useMemo(
    () =>
      resolveStyle(
        modelForContext(model ?? EMPTY_RULE_MODEL, currentContext),
        currentContext.embedAtContext ?? ' native-only',
        activeSelector,
        {
          source: effectiveSource,
          contribs: nativeContribs,
          selectedIndex: selectedNativeIndex,
          selectedEmbedKey,
          ...(currentContext.breakpoint ? { currentTier: breakpointTier(currentContext.breakpoint) } : {}),
          pseudoLayer,
        },
        inline,
      ),
    [model, currentContext, activeSelector, effectiveSource, nativeContribs, selectedNativeIndex, selectedEmbedKey, pseudoLayer, inline],
  );

  // The page is asked which declaration it really applies, and the ranking is checked against it
  // (model/cascadeTruth.ts). Only the element at rest in the base context is checked: the page
  // answers for the element as it renders now, not for a hover state or a ::before box.
  const checkable =
    stateKey === '' && pseudoLayer === undefined && (currentContext.embedAtContext ?? ' native-only') === '' && !/::|:(before|after)\b/.test(activeSelector);
  const checkedProps = useMemo(() => (checkable ? [...ranked.props.keys()] : []), [ranked, checkable]);
  const cascadeTruth = useCascadeTruth(checkedProps);
  const resolved = useMemo(() => (checkable ? applyCascadeTruth(ranked, cascadeTruth) : ranked), [ranked, checkable, cascadeTruth]);

  // The stylesheet the active selector's rules already live in: its selected rule's file
  // (resolveStyle picks that by selector identity and does NOT scope it to the source
  // dropdown, so reading it here can't feed back into itself), else the file of a rule
  // for part of it, such as `.home-hero_height` for `div.home-hero_height[data-x]`.
  const homeEmbedKey = useMemo(
    () =>
      resolved.selectedRule?.embedKey ??
      selectorHomeKey(
        [...(model?.base ?? []), ...(model?.conditional ?? [])].map((matched) => ({
          embedKey: matched.rule.embedKey,
          order: matched.rule.order,
          context: contextKeyOf(matched.rule),
          selectorTexts: [matched.rule.selectorText, ...matched.matchedSelectors.map((selector) => selector.text)],
        })),
        currentContext.embedAtContext ?? '',
        activeSelector,
      ),
    [resolved.selectedRule, model, currentContext, activeSelector],
  );

  // Selecting an element or a selector points "Add custom styles in" at the file that
  // already defines it, so a new declaration joins the rule that's there instead of
  // landing in whichever stylesheet happens to be first in page order (followSource,
  // model/selectorHome.ts). The person's own pick wins until the element or selector
  // changes. Selecting only reads; nothing is written. Left alone inside a component,
  // where the source is pinned to that component's own embed.
  const { manualSourcePickRef, selectionKeyRef } = nativeState;
  const selectionKey = `${elementIdentity}\u0000${activeSelector}`;
  selectionKeyRef.current = selectionKey;
  useEffect(() => {
    if (inComponentContext) {
      return;
    }
    // A selector with no rules anywhere has no home: it goes to the page's own tag, or to the
    // virtual "Create <style>" entry (newStyleTarget.ts). Selecting only moves the dropdown.
    const follow = followSource({ selectionKey, homeKey: homeEmbedKey ?? defaultKey, manualPick: manualSourcePickRef.current });
    manualSourcePickRef.current = follow.manualPick;
    if (follow.kind === 'move') {
      setSourceSelection((previous) => (previous === follow.sourceKey ? previous : follow.sourceKey));
    }
  }, [selectionKey, homeEmbedKey, defaultKey, inComponentContext, manualSourcePickRef, setSourceSelection]);

  useInstanceSource({
    activeSelector,
    contextPagePath: getHost().contextPagePath,
    elementIdentity,
    embedList,
    homeEmbedKey,
    inComponentContext,
    instanceClasses,
    setSourceSelection,
    sourceSelectionRef,
  });
  return { effectiveSource, nativeContextOk, resolved, selectedEmbedKey, selectedNativeIndex };
}

// Inside a component opened from an instance, a selector naming a class that
// instance passed (`.hero_copy` from `column1Class="hero_copy"`) is the page's:
// "Add custom styles in" moves to where the page's class rules live
// (model/instanceClasses.ts), not the component file every instance shares.
// Picking a component selector again moves it back, unless the person chose
// another source since. Runs only when the element, the selector or that
// target changes, so an explicit pick wins until then.
function useInstanceSource(input: {
  readonly activeSelector: string;
  readonly contextPagePath: string | undefined;
  readonly elementIdentity: string;
  readonly embedList: readonly InstanceStyleDocument[];
  readonly homeEmbedKey: string | undefined;
  readonly inComponentContext: boolean;
  readonly instanceClasses: readonly string[];
  readonly setSourceSelection: (key: string | undefined) => void;
  readonly sourceSelectionRef: { readonly current: string | undefined };
}): void {
  const {
    activeSelector,
    contextPagePath,
    elementIdentity,
    embedList,
    homeEmbedKey,
    inComponentContext,
    instanceClasses,
    setSourceSelection,
    sourceSelectionRef,
  } = input;
  const target = useMemo(
    () => (inComponentContext ? instanceSourceKey({ activeSelector, instanceClasses, documents: embedList, contextPagePath, homeEmbedKey }) : undefined),
    [inComponentContext, activeSelector, instanceClasses, embedList, contextPagePath, homeEmbedKey],
  );
  // The source this hook moved to, and the one to go back to.
  const movedRef = useRef<{ readonly key: string; readonly restore: string | undefined } | undefined>(undefined);
  useEffect(() => {
    const moved = movedRef.current;
    if (target !== undefined) {
      if (sourceSelectionRef.current !== target) {
        movedRef.current = { key: target, restore: moved === undefined ? sourceSelectionRef.current : moved.restore };
        setSourceSelection(target);
      }
      return;
    }
    if (moved === undefined) {
      return;
    }
    movedRef.current = undefined;
    // Leaving the component restores the page's pick on its own (useComponentSource).
    if (inComponentContext && sourceSelectionRef.current === moved.key) {
      setSourceSelection(moved.restore);
    }
  }, [elementIdentity, target, inComponentContext, setSourceSelection, sourceSelectionRef]);
}

// The chip picker's selectors and the context dropdown's info.
export function useSelectorChips(
  scanState: ReturnType<typeof useScanState>,
  selectionState: ReturnType<typeof useSelectionState>,
  nativeState: ReturnType<typeof useNativeState>,
  elementTokens: ReturnType<typeof useElementTokens>,
  activeSelectorHook: ReturnType<typeof useActiveSelector>,
  styleContextsHook: ReturnType<typeof useStyleContexts>,
  pendingWrites: ReturnType<typeof usePendingWrites>,
  selectorPick: ReturnType<typeof useSelectorPick>,
) {
  const { removedClasses } = scanState;
  const { documentByKey } = pendingWrites;
  const { selectedSelectorText } = selectionState;
  const { typedLabels } = selectorPick;
  const { nativeModel } = nativeState;
  const { instanceClasses, model, snapshot, tokens } = elementTokens;
  // The open component's node, or, for an instance selected on a page, the root its
  // component writes, read from the component source already loaded for its styles.
  // A component without global styles is read once into the component source cache;
  // its arrival, or a change to the file, bumps the version and recomputes this.
  const componentSourceTick = useComponentSourceTick();
  const componentMarkup = useMemo(
    () => elementTokens.componentMarkup ?? (snapshot === undefined ? undefined : selectedInstanceMarkup(documentByKey.values(), componentSource)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the tick stands for the cache's contents
    [elementTokens.componentMarkup, snapshot, documentByKey, componentSourceTick],
  );
  // While the instance's component file is still being read, its chips keep the colour
  // they last settled in (chipProvenanceMemory.ts); the read only refines it.
  const provenancePending = useMemo(
    () =>
      elementTokens.componentMarkup === undefined && snapshot !== undefined && selectedInstanceMarkupPending(documentByKey.values(), componentSourcePending),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the tick stands for the cache's contents
    [elementTokens.componentMarkup, snapshot, documentByKey, componentSourceTick],
  );
  const instanceScope = selectedInstanceScope();
  const rememberedGreen = provenancePending && instanceScope !== undefined ? rememberedGreenChips(instanceScope) : undefined;
  const { activeSelector } = activeSelectorHook;
  const { currentContext, styleContexts } = styleContextsHook;
  const pseudo = usePanelLayer();

  // Every selector (with styles) that targets this element in the current context —
  // the element's own classes, stateful, and complex/ancestor selectors — for the
  // chip picker. Include the active selector even when it has no rule yet (a fresh
  // pick/typed one) so it shows as selected while you add its first property.
  const selectorChips = useMemo<MatchedSelector[]>(
    () =>
      chipsFor({
        model: model === undefined ? undefined : modelForContext(model, currentContext),
        nativeModel,
        currentContext,
        activeSelector,
        selectedSelectorText,
        tokens,
        classList: snapshot?.classList ?? [],
        removedClasses,
        pseudo,
        elementTag: snapshot?.tag,
        instanceClasses,
        componentMarkup,
        rememberedGreen,
        typedLabels,
      }),
    [
      rememberedGreen,
      model,
      nativeModel,
      currentContext,
      activeSelector,
      selectedSelectorText,
      tokens,
      snapshot,
      removedClasses,
      pseudo,
      instanceClasses,
      componentMarkup,
      typedLabels,
    ],
  );

  // A settled answer is remembered, so the next read of the same component starts
  // from it. Never while pending: that would remember the memory.
  useEffect(() => {
    if (!provenancePending && instanceScope !== undefined) {
      rememberChipProvenance(instanceScope, {
        greenKeys: selectorChips.filter((chip) => chip.inComponentMarkup === true).map((chip) => selectorKey(chip.text)),
        plainKeys: selectorChips.filter((chip) => chip.inComponentMarkup !== true && chip.pending !== true).map((chip) => selectorKey(chip.text)),
      });
    }
  }, [provenancePending, instanceScope, selectorChips]);

  // Per-context dropdown info: embed hasStyles/combos (for the dot + auto-highlight)
  // plus whether the breakpoint carries native values.
  // Every selector in the stylesheets, not only the element's: a row says what its
  // query holds. Rebuilt per scan, as documentByKey is.
  const querySelectorIndex = useMemo(() => indexQuerySelectors([...documentByKey.values()]), [documentByKey]);
  const contextInfos = useMemo<ContextInfo[]>(() => {
    // Each row read through its own placement (model/queryWrapper.ts): a nested
    // row's dot is about that block, and its wrapper is where the block is.
    const embedInfos = indexPlacedContexts(model ?? EMPTY_RULE_MODEL, styleContexts, querySelectorIndex, pseudo);
    return styleContexts.map((sc, index) => {
      const embed = embedInfos[index];
      const nativeHas = sc.breakpoint ? nativeHasValues(nativeModel, sc.breakpoint) : false;
      return {
        key: sc.key,
        hasStyles: (embed?.hasStyles ?? false) || nativeHas,
        styledCombos: embed?.styledCombos ?? [],
        bestTokens: embed?.bestTokens,
        ...(embed?.wrapper === undefined ? {} : { wrapper: embed.wrapper }),
        ...(embed?.querySelectors === undefined ? {} : { querySelectors: embed.querySelectors }),
      };
    });
  }, [model, styleContexts, nativeModel, querySelectorIndex, pseudo]);

  // The dropdown's order (model/contextOrder.ts): Base, the queries this element
  // has styles in, the ones its nearest relatives have styles in, then the rest.
  // The class index is rebuilt per scan (documentByKey is), which is also when
  // the selection or the rules change; relatives come from the host's page tree,
  // so ordering asks the canvas nothing.
  const queryIndex = useMemo(
    () =>
      indexQueriesByClass(rebuildRules([...documentByKey.values()]), (atContext, rule) => {
        // A nested block's row is its placed key; only a top-level query can be a breakpoint's row.
        const placed = ruleContextKey(rule);
        const breakpoint = placed === atContext ? breakpointForAtContext(atContext) : undefined;
        return breakpoint === undefined ? ruleSourcedContextKey(rule) : `bp:${breakpoint}`;
      }),
    [documentByKey],
  );
  const orderedContexts = useMemo(() => {
    const own = new Set(contextInfos.filter((info) => info.hasStyles).map((info) => info.key));
    const host = getHost();
    const relatives = relativeContexts(relativesOf(host.nodes, host.selectedId), queryIndex);
    return orderContexts(styleContexts, own, relatives);
  }, [contextInfos, queryIndex, styleContexts]);
  return { contextInfos, orderedContexts, selectorChips };
}

// The canvas page's root font size, for a `rem` query width. The canvas query
// protocol does not report the root element's computed font size, so this is
// the browser default; a page that changes it gets a canvas a little off the
// query's edge, still on the side the arithmetic put it.
const ROOT_FONT_SIZE_PX = 16;

// Puts the canvas where Base holds, through the host's one width or device action.
function showBaseOnCanvas(atContexts: readonly string[]): void {
  const target = baseCanvasTarget(atContexts, ROOT_FONT_SIZE_PX);
  const host = getHost();
  switch (target.kind) {
    case 'width':
      host.setCanvasWidth?.(target.widthPx);
      return;
    case 'desktop':
      host.showDesktopCanvas?.();
      return;
    case 'keep':
      return;
    default: {
      const exhaustive: never = target;
      return exhaustive;
    }
  }
}

// Puts the canvas on a picked row's placement (embed/followTransition.ts rowPlacement), through the host's
// own width and Desktop actions, the ones the toolbar uses.
function showRowOnCanvas(placement: RowPlacement): void {
  const host = getHost();
  switch (placement.kind) {
    case 'width':
      host.setCanvasWidth?.(placement.widthPx);
      return;
    case 'desktop':
      host.showDesktopCanvas?.();
      return;
    case 'none':
      return;
    default: {
      const exhaustive: never = placement;
      return exhaustive;
    }
  }
}

// Switch context, keeping or re-picking a selector styled there.
export function useContextChange(
  selectionState: ReturnType<typeof useSelectionState>,
  nativeState: ReturnType<typeof useNativeState>,
  elementTokens: ReturnType<typeof useElementTokens>,
  activeSelectorHook: ReturnType<typeof useActiveSelector>,
  selectorPick: ReturnType<typeof useSelectorPick>,
  styleContextsHook: ReturnType<typeof useStyleContexts>,
  inlineState: InlineState,
) {
  const { context, contextStale, pendingDefaultRef, setContext, setContextStale } = selectionState;
  const { nativeModel } = nativeState;
  const { model, scan } = elementTokens;
  const { activeSelector } = activeSelectorHook;
  const { selectActiveSelector, setTypedContexts } = selectorPick;
  const { inlineActive, styleContexts, reachPending } = styleContextsHook;
  const { nodeId: inlineNodeId, setPick } = inlineState;
  const [followMode, setFollowMode] = useFollowMode(getHost().projectPath);
  const canvasWidthPx = useCanvasWidthPx();
  // In a desktop-first component the breakpoint that holds at the canvas width is the target even before
  // any rule is written for it (embed/followBreakpoint.ts); its row is added to the ones that hold.
  const { resolved: projectBreakpoints } = useProjectBreakpoints(getHost().projectPath);
  const breakpointTarget = useMemo(
    () => (canvasWidthPx === undefined ? undefined : followBreakpoint(styleContexts, canvasWidthPx, projectBreakpoints)),
    [canvasWidthPx, styleContexts, projectBreakpoints],
  );
  // The row following picks at a width: the canvas's now, or the one a pick would move it to (followTransition.ts).
  const followKeyAt = useCallback(
    (widthPx: number): string => {
      const target = followBreakpoint(styleContexts, widthPx, projectBreakpoints);
      const rows =
        target === undefined || target.existingKey !== undefined ? styleContexts : [...styleContexts, { key: target.query, embedAtContext: target.query }];
      return followedContextKey(rows, widthPx, ROOT_FONT_SIZE_PX);
    },
    [styleContexts, projectBreakpoints],
  );
  // The row that holds at the canvas's width, whether or not the panel is following it.
  const matchedKey = useMemo(() => (canvasWidthPx === undefined ? undefined : followKeyAt(canvasWidthPx)), [canvasWidthPx, followKeyAt]);

  // Switching context auto-selects a selector that has styles in the new query:
  // keep the current pick if it's styled there, otherwise jump to the strongest.
  // `canvas` says whether the switch moves the canvas to the query's width: a person's pick
  // does; following the canvas, or unchecking the matched query, must not (the canvas is
  // where the person put it, and it is the target that moves, never the other way round).
  const changeContext = useCallback(
    (next: ContextKey, options: { readonly canvas: 'move' | 'keep'; readonly selector: 'repick' | 'keep' }) => {
      if (options.selector === 'repick') {
        pendingDefaultRef.current = false;
      }
      setContext(next);
      const nextContext = styleContexts.find((entry) => entry.key === next);
      // A picked media query moves the canvas inside it, so the styles written
      // there show (model/queryWidth.ts). The canvas becomes a `custom` width,
      // never `desktop`, so this can't trip the Desktop-returns-to-Base rule
      // (model/deviceContext.ts) and undo the pick it was made for.
      if (options.canvas === 'move') {
        if (nextContext?.embedAtContext) {
          const width = canvasWidthForQuery(nextContext.embedAtContext, ROOT_FONT_SIZE_PX);
          if (width.kind === 'width') {
            getHost().setCanvasWidth?.(width.widthPx);
          }
        } else if (next === '') {
          // Base moves the canvas to where Base is the layer in effect, judged by the
          // queries this same dropdown lists for the element (styleContexts): below the
          // smallest of mobile-first queries, above the largest of desktop-first ones, else
          // the desktop preset through the toolbar's own desktop action (model/baseWidth.ts).
          showBaseOnCanvas(styleContexts.map((entry) => entry.embedAtContext ?? ''));
        }
      }
      if (options.selector === 'keep' || !nextContext || !model) {
        return;
      }
      // Only selectors with styles IN this context (drop the dimmed other-context ones).
      // Never jump to a global selector (`:focus-visible`, `*`): editing one edits
      // most of the site, and it isn't about this element.
      // …and only the box in view's: a query styling just the ::after is no reason
      // to move the element's pick onto it.
      const styled = pseudoLayerChips(styledSelectorsFor(modelForContext(model, nextContext), nativeModel, nextContext), readPanelLayer()).filter(
        (entry) => entry.inContext !== false && !isGlobalSelector(entry.text),
      );
      if (!styled.length) {
        return;
      }
      if (activeSelector && styled.some((entry) => selectorsMatch(entry.text, activeSelector))) {
        return;
      }
      const strongest = styled[styled.length - 1];
      if (strongest !== undefined) {
        selectActiveSelector(strongest.text);
      }
    },
    [styleContexts, model, nativeModel, activeSelector, selectActiveSelector, pendingDefaultRef, setContext],
  );
  const changeContextRef = useRef(changeContext);
  changeContextRef.current = changeContext;

  // A row picked while following moves the canvas to it, and following must not snap the target back
  // to the row at the old width before the canvas reports the new one. Held until the width changes
  // (one pick, one width); any later pick or toggle replaces or clears it.
  const pickPendingRef = useRef<{ readonly fromWidthPx: number } | undefined>(undefined);

  // The dropdown's pick and the follow toggle (the link on the trigger and the "0" key) are one
  // table, embed/followTransition.ts; this applies its answer. Where no canvas width is known there
  // is nothing to follow, and a pick is the style target alone, moving the canvas as it always did.
  const pickContext = useCallback(
    // `target` is what the pick is for: a rule, or the style attribute, which has Base only and picks no selector.
    (next: ContextKey, target: 'rule' | 'attribute') => {
      assert(target === 'rule' || next === '', 'pickContext: the style attribute has Base only');
      if (canvasWidthPx === undefined) {
        changeContext(next, { canvas: 'move', selector: target === 'rule' ? 'repick' : 'keep' });
        return;
      }
      const row = styleContexts.find((entry) => entry.key === next) ?? { key: next, embedAtContext: next };
      const placement = rowPlacement(row, styleContexts, projectBreakpoints, ROOT_FONT_SIZE_PX, followKeyAt);
      const outcome = followTransition(
        { following: followMode === 'follow', targetIsBase: context === '' },
        { kind: 'pick', holdsAtCanvas: next === matchedKey, placement },
      );
      assert(outcome.target === 'row', 'onContextChange: a pick always targets the picked row');
      assert(outcome.canvas === 'keep' || placement.kind !== 'none', 'onContextChange: the canvas moves only to a placement');
      pickPendingRef.current = outcome.canvas === 'move' ? { fromWidthPx: canvasWidthPx } : undefined;
      setFollowMode(outcome.following ? 'follow' : 'pinned');
      changeContext(next, { canvas: 'keep', selector: next === context || target === 'attribute' ? 'keep' : 'repick' });
      if (outcome.canvas === 'move') {
        showRowOnCanvas(placement);
      }
    },
    [followMode, context, matchedKey, canvasWidthPx, styleContexts, projectBreakpoints, followKeyAt, changeContext, setFollowMode],
  );

  // The dropdown's pick. A query picked while the style attribute is the target leaves the attribute, in the
  // same update, so what is typed next goes into a rule in that query and never into the attribute. Base keeps it.
  const onContextChange = useCallback(
    (next: ContextKey) => {
      if (inlineActive && next !== '') {
        assert(inlineNodeId !== undefined, 'onContextChange: the attribute is the target only of a selected node');
        setPick({ nodeId: inlineNodeId, target: 'rule' });
        pickContext(next, 'rule');
        return;
      }
      pickContext(next, inlineActive ? 'attribute' : 'rule');
    },
    [inlineActive, inlineNodeId, setPick, pickContext],
  );

  // The person picking the "Inline styles" chip: the dropdown goes to Base exactly as if Base were picked in it,
  // following and canvas width included. With the target and the canvas already on Base there is nothing to pick.
  const showBaseForAttribute = useCallback(() => {
    const canvasOnBase = matchedKey === undefined || matchedKey === '';
    if (context === '' && canvasOnBase) {
      return;
    }
    pickContext('', 'attribute');
  }, [context, matchedKey, pickContext]);

  // The element's rules and the reach of its nested queries have both been answered.
  const settled = (scan === undefined || scan.settled) && !reachPending;

  // The selection moved: once the new element's queries are known, the query the panel was in stays only
  // where this element offers it, else it is the row that holds at the canvas while following, else Base
  // (model/activeQuery.ts). Done while rendering, from state, so the first frame that draws the settled
  // element already has its target; an effect would paint the old query for a frame first. Until the
  // element settles the list is partial and nothing is judged. A rename or a typed query is no selection
  // change, so it never passes through here.
  if (contextStale && settled) {
    const available = styleContexts.flatMap((entry) => (entry.key === '' ? [] : [entry.key, splitSourcedKey(entry.key).placed]));
    const resolved = resolveActiveQuery({
      previous: context,
      available,
      followedKey: followMode === 'follow' ? matchedKey : undefined,
    });
    setContextStale(false);
    // The style attribute holds the target on Base (useStyleContexts).
    if (!inlineActive && resolved !== context) {
      setContext(resolved);
    }
  }

  // Moves the target to the row following picks, in the same update as whatever else the caller changes. A
  // breakpoint nobody has written yet is registered like a typed query: it is listed and checked, and the first
  // style written under it creates the block. Nothing is written here, the canvas stays, the selector stays.
  const retargetTo = useCallback(
    (target: ContextKey) => {
      if (breakpointTarget !== undefined && breakpointTarget.existingKey === undefined && target === breakpointTarget.query) {
        setTypedContexts((previous) => (previous.includes(target) ? previous : [...previous, target]));
      }
      changeContextRef.current(target, { canvas: 'keep', selector: 'keep' });
    },
    [breakpointTarget, setTypedContexts],
  );

  // The link on the trigger and the "0" key: turning following off while on a query edits Base with the
  // canvas where it is; turning it on targets the row that holds at the canvas in the same update, so no
  // frame shows the link on beside the old target. `from` is the mode the key read.
  const toggleFollow = useCallback(
    (from: FollowMode) => {
      const outcome = followTransition({ following: from === 'follow', targetIsBase: context === '' }, { kind: 'toggle' });
      assert(outcome.canvas === 'keep', 'toggleFollow: the toggle never moves the canvas');
      assert(outcome.target !== 'row', 'toggleFollow: the toggle picks no row');
      pickPendingRef.current = undefined;
      setFollowMode(outcome.following ? 'follow' : 'pinned');
      switch (outcome.target) {
        case 'base':
          changeContext('', { canvas: 'keep', selector: 'keep' });
          return;
        case 'matched':
          // Until the element's rules are read the follow effect below retargets once they are (followRetargetKey).
          // The style attribute stays on Base; following takes the canvas's row once a rule is picked.
          if (!inlineActive && settled && matchedKey !== undefined && matchedKey !== context) {
            retargetTo(matchedKey);
          }
          return;
        case 'keep':
          return;
        default: {
          const exhaustive: never = outcome.target;
          return exhaustive;
        }
      }
    },
    [context, settled, inlineActive, matchedKey, changeContext, retargetTo, setFollowMode],
  );
  useFollowToggleHandler(toggleFollow);

  // While following, the target is the row that holds at the canvas's width. It moves the
  // target only: no write, no canvas move, and the active selector stays where it is. The
  // dropdown, if open, just checks the new row in place. It waits while the style attribute
  // is the target, which has Base only; the mode itself is left as the person set it.
  const following = followMode === 'follow' && matchedKey !== undefined;
  useEffect(() => {
    const pending = pickPendingRef.current;
    if (pending !== undefined && pending.fromWidthPx !== canvasWidthPx) {
      // The canvas reached the picked row's width: following takes over from here.
      pickPendingRef.current = undefined;
    }
    const pickPending = pickPendingRef.current !== undefined;
    const target = followRetargetKey({ following: following && !inlineActive, settled, matchedKey, context, pickPending });
    if (target !== undefined) {
      retargetTo(target);
    }
  }, [following, inlineActive, settled, matchedKey, context, canvasWidthPx, retargetTo]);

  // The follow control exists only where there is a canvas width to follow. Checking the
  // matching row or the link on the trigger lets go of a hold; resizing the canvas never does.
  // The link is drawn with the target it belongs to: the trigger shows the last settled target while a
  // new one is read (useEditorWrites useHeldWhileUnsettled), and a link turned off a frame before Base
  // shows would paint "< 48rem, held", a state the person never chose. Held by the same `settled`.
  const followingShownRef = useRef(followMode === 'follow');
  if (settled) {
    followingShownRef.current = followMode === 'follow';
  }
  const contextFollow =
    canvasWidthPx === undefined
      ? undefined
      : {
          following: followingShownRef.current,
          onFollow: () => toggleFollow('pinned'),
          onHold: () => toggleFollow('follow'),
        };
  return { onContextChange, showBaseForAttribute, contextFollow, contextsSettled: settled };
}
