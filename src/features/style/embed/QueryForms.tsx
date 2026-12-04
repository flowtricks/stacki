import { centralIcon } from '../../../ui/central/CentralIcon';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { check as centralCheck, chevronDown as centralChevronDown } from '../../../ui/central/centralGeometry';
import type { InlineChip, InlineCodeView } from './useInlineTarget';
import { InlineBranchEditor, InlineBranchPicker } from './InlineBranchEditor';
import { useDraftOverSource } from './useDraftOverSource';
import { CodeBlock } from '../../../ui/CodeBlock';
import Popup from '../../../ui/Popup';
import TipAnchor from '../../../ui/TipAnchor';
import { reportErrorToast } from '../../../ui/errorNotices';
// Media and container queries — picking one, adding and editing it — and the
// style card's CSS code view (EmbedEditor.tsx).

const ChevronDownGlyph = centralIcon(centralChevronDown, 12);

import type { ClassPlacement } from '../../../editor/classAttr';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { CodeEditor } from '../components/CssCodeEditor';
import { ruleChainText, ruleTextFromChain } from '../model/cssRuleText';
import SegmentedControl, { type SegmentedOption } from '../../../ui/SegmentedControl';
import { useProjectBreakpoints } from '../../../ipc/useProjectBreakpoints';
import { getHost } from '../model/host';
import { breakpointLabel } from '../../../lib/breakpointLabel';
import { iconFor } from '../../../../shared/properties/breakpointIcon';
import { deviceIcon } from './breakpointIcons';
import { defaultDirection, parseCustom, suggestionMatches, suggestionsFor, type CustomQuery, type QueryDirection } from './addQueryModel';
import { type MatchedRule, type RuleModel } from '../model/cascade';
import { cssTokens } from '../model/cssCode';
import { buildCssRuleView, type CssRuleRange, type CssRuleView } from '../model/cssRuleView';
import {
  ruleOnLayer,
  selectorsMatch,
  type ContextInfo,
  type ContextKey,
  type MatchedSelector,
  type PanelLayer,
  type ResolvedStyle,
  type StyleContext,
} from '../model/resolved';
import { selectorLayerOf } from '../model/selectors';
import type { ElementSnapshot, ParsedRule } from '../model/styleTypes';
import { type LiveSetProp, type SetProp } from './EditorBasics';
import type { PreviewProp } from '../connectFieldHelpers';
import { usePanelLayer } from './editorModel';
import { type SourceOption, type SelectorSuggestion } from './LayoutRows';
import { useHighlightInView, queryModes, type QuerySuggestion, type QueryComboProps } from './SelectorPicker';
import type { SourcePinView } from './usePinnedSource';

export function QueryCombo(props: QueryComboProps) {
  const { draft, setDraft, onSubmit, onCancel, suggestions, ariaLabel } = props;
  const { initial = '', selectOnFocus = false } = props;
  const [open, setOpen] = useState(true);
  const [highlight, setHighlight] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useFocusOnMount({ inputRef, selectOnFocus });

  const filtered = useMemo(() => filteredQueries(suggestions, draft, initial), [suggestions, draft, initial]);
  const showList = open && filtered.length > 0;
  useHighlightInView({ listRef, highlight, showList });

  const submit = (text: string) => {
    const trimmed = text.trim();
    if (trimmed && trimmed !== '@') {
      onSubmit(trimmed);
    }
  };
  const combo = { draft, setDraft, open, setOpen, highlight, setHighlight, filtered, showList };

  return (
    <div className="embed-editor_add-query-field">
      <input
        ref={inputRef}
        className="u-input embed-editor_add-query-input"
        value={draft}
        placeholder="@media (width < 50em)"
        spellCheck={false}
        role="combobox"
        aria-expanded={showList}
        aria-autocomplete="list"
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(event) => {
          setDraft(event.target.value);
          setOpen(true);
          setHighlight(-1);
        }}
        onKeyDown={(event) => queryKeyDown(event, combo, { submit, onCancel })}
        aria-label={ariaLabel}
      />
      {showList ? (
        <QuerySuggestionList
          onClose={() => setOpen(false)}
          listRef={listRef}
          filtered={filtered}
          highlight={highlight}
          setHighlight={setHighlight}
          submit={submit}
        />
      ) : undefined}
    </div>
  );
}

// Focus the field on mount: select the whole value (editing), or park the caret at
// its end (adding).
export function useFocusOnMount({ inputRef, selectOnFocus }: { inputRef: React.RefObject<HTMLInputElement>; selectOnFocus: boolean }) {
  useEffect(() => {
    const input = inputRef.current;
    if (!input) {
      return;
    }
    input.focus();
    if (selectOnFocus) {
      input.select();
    } else {
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }, [selectOnFocus, inputRef]);
}

export function QuerySuggestionList({
  onClose,
  listRef,
  filtered,
  highlight,
  setHighlight,
  submit,
}: {
  readonly onClose: () => void;
  listRef: React.RefObject<HTMLDivElement>;
  filtered: QuerySuggestion[];
  highlight: number;
  setHighlight: (index: number) => void;
  submit: (text: string) => void;
}) {
  const translate = useTranslate();
  return (
    <Popup
      mode="popover"
      portal={false}
      onClose={onClose}
      className="embed-editor_selector-suggest"
      ref={listRef}
      role="listbox"
      label={translate('styleModel.embed.query.suggestions')}
    >
      {filtered.map((suggestion, i) => (
        <button
          key={`${suggestion.kind}:${suggestion.query}`}
          type="button"
          role="option"
          aria-selected={i === highlight}
          className={`embed-editor_suggest-item ${i === highlight ? 'is-active' : ''}`}
          onMouseDown={(event) => event.preventDefault()}
          onMouseMove={() => setHighlight(i)}
          onClick={() => submit(suggestion.query)}
        >
          <span className="embed-editor_suggest-sel">{suggestion.query}</span>
          <span className="embed-editor_suggest-kind">{suggestion.kind}</span>
        </button>
      ))}
    </Popup>
  );
}

// Filtering is for narrowing a query being typed. A field holding a WHOLE query — the
// one being renamed, or a suggestion just picked — has nothing left to narrow:
// matching it against itself leaves a list of one, hiding the very queries you opened
// the field to switch to. So a complete query shows them all.
export function filteredQueries(suggestions: QuerySuggestion[], draft: string, initial: string): QuerySuggestion[] {
  const query = draft.trim().toLowerCase();
  const whole = query === initial.trim().toLowerCase() || suggestions.some((suggestion) => suggestion.query.toLowerCase() === query);
  if (!query || query === '@' || whole) {
    return suggestions;
  }
  return suggestions.filter((suggestion) => suggestion.query.toLowerCase().includes(query));
}

// The query field's keys: ↓/↑ move the highlight (opening the list), Enter submits the
// highlighted suggestion or the typed query, Tab fills the highlighted (or first)
// suggestion in, Escape closes the list and then cancels the form.
export function queryKeyDown(
  event: ReactKeyboardEvent<HTMLInputElement>,
  combo: {
    draft: string;
    setDraft: (next: string) => void;
    open: boolean;
    setOpen: (open: boolean) => void;
    highlight: number;
    setHighlight: React.Dispatch<React.SetStateAction<number>>;
    filtered: QuerySuggestion[];
    showList: boolean;
  },
  actions: { submit: (text: string) => void; onCancel: () => void },
) {
  const { highlight, filtered, showList } = combo;
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    combo.setOpen(true);
    combo.setHighlight((previous) => Math.min(previous + 1, filtered.length - 1));
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    combo.setHighlight((previous) => Math.max(previous - 1, -1));
  } else if (event.key === 'Enter') {
    event.preventDefault();
    const highlighted = showList && highlight >= 0 ? filtered[highlight] : undefined;
    actions.submit(highlighted ? highlighted.query : combo.draft);
  } else if (event.key === 'Tab') {
    const pick = highlight >= 0 ? filtered[highlight] : filtered[0];
    if (showList && pick) {
      event.preventDefault();
      combo.setDraft(pick.query);
      combo.setHighlight(-1);
    }
  } else if (event.key === 'Escape') {
    event.preventDefault();
    if (combo.open && combo.draft.trim() !== '@') {
      combo.setOpen(false);
    } else {
      actions.onCancel();
    }
  }
}

// Inline form to add a query to the current selector, choosing whether it WRAPS the selector (a
// new at-rule block) or NESTS inside the selector's existing rule (CSS nesting; needs a picked
// selector). It is suggestion-first: the project's breakpoints, each with the exact condition it
// would write for the chosen direction (Mobile first `width >= X`, Desktop first `width < X`), in
// the preview bar's order, then a Custom row for any width the Settings editor accepts (or a whole
// at-rule typed by hand, as the old field allowed). Only Enter or a click writes; browsing and
// typing never do. A condition that exists already is checked and only switches the edit target.
export function AddQueryForm({
  canNest,
  contexts,
  onAdd,
  onExisting,
  onCancel,
}: {
  canNest: boolean;
  contexts: readonly StyleContext[];
  onAdd: (query: string, mode: 'wrap' | 'nest') => void;
  onExisting: (key: ContextKey) => void;
  onCancel: () => void;
}) {
  const translate = useTranslate();
  const { resolved } = useProjectBreakpoints(getHost().projectPath);
  const lengthUnit = getHost().lengthUnit;
  const [mode, setMode] = useState<'wrap' | 'nest'>('nest');
  const [direction, setDirection] = useState<QueryDirection>(() => defaultDirection(contexts.map((context) => context.embedAtContext ?? '')));
  const [draft, setDraft] = useState('');
  const [highlight, setHighlight] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => listRef.current?.focus(), []);
  const suggestions = useMemo(() => suggestionsFor(resolved, direction, contexts), [resolved, direction, contexts]);
  const shown = suggestions.filter((suggestion) => suggestionMatches(suggestion, draft, breakpointLabel(suggestion.breakpoint, translate)));
  const custom = parseCustom(draft, { direction, lengthUnit, contexts });
  const active = shown[Math.min(highlight, shown.length - 1)];
  const write = (query: string, existingKey: ContextKey | undefined) => {
    if (existingKey === undefined) {
      onAdd(query, canNest ? mode : 'wrap');
    } else {
      onExisting(existingKey);
    }
  };
  const addCustom = () => {
    if (custom.kind === 'width') {
      write(custom.query, custom.existingKey);
    } else if (custom.kind === 'raw') {
      onAdd(custom.query, canNest ? mode : 'wrap');
    } else if (custom.kind === 'invalid') {
      // The field already wears the error look; the reason is one toast per commit, never a line under the field.
      reportErrorToast(customPreview(custom, translate));
    }
  };
  const onListKey = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlight((previous) => Math.min(previous + 1, shown.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlight((previous) => Math.max(previous - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (active !== undefined) {
        write(active.query, active.existingKey);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
    }
  };
  const directionOptions: SegmentedOption<QueryDirection>[] = [
    { value: 'up', label: translate('styleModel.embed.query.mobileFirst') },
    { value: 'down', label: translate('styleModel.embed.query.desktopFirst') },
  ];
  return (
    <div className="embed-editor_add-query is-suggested">
      <div className="embed-editor_add-query-controls">
        {/* Why nesting is off is the control's tooltip: a line under the row would shift the panel when a selection changes. */}
        <TipAnchor text={canNest ? undefined : translate('styleModel.embed.query.pickToNest')}>
          <SegmentedControl
            className="embed-editor_add-query-mode"
            options={queryModes(translate)}
            value={canNest ? mode : 'wrap'}
            onChange={setMode}
            ariaLabel={translate('styleModel.embed.query.howToAdd')}
            disabled={!canNest}
            widthMode="hug"
          />
        </TipAnchor>
        <div className="embed-editor_add-query-actions">
          <button type="button" className="u-button is-ghost is-small" onClick={onCancel}>
            {translate('ui.cancel')}
          </button>
        </div>
      </div>
      <SegmentedControl
        className="embed-editor_add-query-direction"
        options={directionOptions}
        value={direction}
        onChange={(next) => {
          setDirection(next);
          setHighlight(0);
        }}
        ariaLabel={translate('styleModel.embed.query.direction')}
        widthMode="hug"
      />
      <div
        ref={listRef}
        className="embed-editor_aq-list"
        role="listbox"
        tabIndex={0}
        aria-label={translate('styleModel.embed.query.breakpoints')}
        aria-activedescendant={active === undefined ? undefined : `aq-${active.breakpoint.id}`}
        onKeyDown={onListKey}
      >
        {shown.map((suggestion, index) => {
          const name = breakpointLabel(suggestion.breakpoint, translate);
          const added = suggestion.existingKey !== undefined;
          return (
            <div
              key={suggestion.breakpoint.id}
              id={`aq-${suggestion.breakpoint.id}`}
              role="option"
              aria-selected={added}
              aria-label={added ? `${name}, ${suggestion.condition}, ${translate('styleModel.embed.query.alreadyAdded')}` : `${name}, ${suggestion.condition}`}
              className={['embed-editor_aq-row', index === Math.min(highlight, shown.length - 1) ? 'is-active' : '', added ? 'is-added' : '']
                .filter(Boolean)
                .join(' ')}
              onMouseEnter={() => setHighlight(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => write(suggestion.query, suggestion.existingKey)}
            >
              <span className="embed-editor_aq-icon">{deviceIcon(iconFor(suggestion.breakpoint, resolved))}</span>
              <span className="embed-editor_aq-name">{name}</span>
              <span className="embed-editor_aq-detail">{added ? translate('styleModel.embed.query.alreadyAdded') : suggestion.condition}</span>
              <span className="embed-editor_aq-check">{added ? <CheckGlyph /> : undefined}</span>
            </div>
          );
        })}
      </div>
      <div className="embed-editor_aq-custom">
        <input
          className="u-input embed-editor_aq-input"
          value={draft}
          placeholder={translate('styleModel.embed.query.customPlaceholder')}
          spellCheck={false}
          aria-label={translate('styleModel.embed.query.custom')}
          aria-invalid={custom.kind === 'invalid'}
          onChange={(event) => {
            setDraft(event.target.value);
            setHighlight(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              addCustom();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              onCancel();
            }
          }}
        />
        {/* What Add will do is the button's tooltip, so the form keeps its height as the text changes. */}
        <TipAnchor text={custom.kind === 'width' || custom.kind === 'raw' ? customPreview(custom, translate) : undefined}>
          <button type="button" className="u-button is-primary is-small" onClick={addCustom} disabled={custom.kind !== 'width' && custom.kind !== 'raw'}>
            {translate('styleModel.embed.query.add')}
          </button>
        </TipAnchor>
      </div>
    </div>
  );
}

// The Custom row's live line: what will be added, or why nothing will be.
function customPreview(custom: CustomQuery, translate: ReturnType<typeof useTranslate>): string {
  switch (custom.kind) {
    case 'empty':
      return '';
    case 'raw':
      return translate('styleModel.embed.query.willAdd', { query: custom.query });
    case 'width':
      if (custom.existingKey !== undefined) {
        return translate('styleModel.embed.query.alreadyAdded');
      }
      return translate(custom.converted ? 'styleModel.embed.query.willAddRem' : 'styleModel.embed.query.willAdd', { query: custom.query });
    case 'invalid':
      switch (custom.code) {
        case 'pxWhole':
          return translate('styleModel.embed.query.invalidPxWhole');
        case 'range':
          return translate('styleModel.embed.query.invalidRange');
        case 'syntax':
          return translate('styleModel.embed.query.invalidSyntax');
        default: {
          const exhaustive: never = custom.code;
          return exhaustive;
        }
      }
    default: {
      const exhaustive: never = custom;
      return exhaustive;
    }
  }
}

const CheckGlyph = centralIcon(centralCheck, 12);

// Rename a query wherever this stylesheet spells it. A breakpoint is one idea
// written in several places — this component's four `@media (width >= 64rem)`
// blocks are one breakpoint — so editing it here rewrites every one of them, and
// the count says how many before you commit to it.
export function EditQueryForm({
  query,
  uses,
  sourceLabel,
  suggestions,
  onRename,
  onCancel,
}: {
  query: string;
  uses: number;
  sourceLabel: string;
  suggestions: QuerySuggestion[];
  onRename: (from: string, to: string) => void;
  onCancel: () => void;
}) {
  const translate = useTranslate();
  const [draft, setDraft] = useState(query);
  const changed = draft.trim() !== '' && draft.trim() !== '@' && draft.trim() !== query;
  const submit = (text: string) => {
    const trimmed = text.trim();
    if (trimmed && trimmed !== '@' && trimmed !== query) {
      onRename(query, trimmed);
    }
  };

  return (
    <div className="embed-editor_add-query is-rename">
      <div className="embed-editor_add-query-controls">
        <span className="embed-editor_add-query-count" data-tooltip={translate('styleModel.embed.query.blocksIn', { count: uses, source: sourceLabel })}>
          {translate('styleModel.embed.query.blocksIn', { count: uses, source: sourceLabel })}
        </span>
        <div className="embed-editor_add-query-actions">
          <button type="button" className="u-button is-ghost is-small" onClick={onCancel}>
            {translate('ui.cancel')}
          </button>
          <button type="button" className="u-button is-primary is-small" onClick={() => submit(draft)} disabled={!changed}>
            {translate('styleModel.embed.query.rename')}
          </button>
        </div>
      </div>
      <QueryCombo
        draft={draft}
        setDraft={setDraft}
        onSubmit={submit}
        onCancel={onCancel}
        suggestions={suggestions}
        ariaLabel={translate('styleModel.embed.query.query')}
        initial={query}
        selectOnFocus
      />
    </div>
  );
}

export function cssRuleMatchesSelector(matched: MatchedRule, selector: string): boolean {
  if (selectorsMatch(matched.rule.selectorText, selector)) {
    return true;
  }
  return matched.matchedSelectors.some((entry) => selectorsMatch(entry.text, selector));
}

export function cssRuleMatchesVisibleSelector(matched: MatchedRule, visibleSelectors: readonly string[]): boolean {
  return visibleSelectors.some((selector) => cssRuleMatchesSelector(matched, selector));
}

/** A rule as the box in view reads it: a mixed list marks only that box's members. */
export function cssRuleForLayer(matched: MatchedRule, layer: PanelLayer): MatchedRule {
  if (layer === 'every' || !ruleOnLayer(matched, layer)) {
    return matched;
  }
  return { ...matched, matchedSelectors: matched.matchedSelectors.filter((selector) => selectorLayerOf(selector.pseudoElement) === layer) };
}

export function cssSelectorLine(line: string, lineFrom: number, matchedRanges: readonly CssRuleRange[]): ReactNode {
  const segments: ReactNode[] = [];
  let cursor = 0;
  for (const range of matchedRanges) {
    const from = Math.max(0, range.from - lineFrom);
    const to = Math.min(line.length, range.to - lineFrom);
    if (to <= from) {
      continue;
    }
    if (from > cursor) {
      segments.push(
        <span key={`plain:${cursor}`} className="embed-editor_css-code-selector-unmatched">
          {line.slice(cursor, from)}
        </span>,
      );
    }
    segments.push(
      <span key={`matched:${from}`} className="embed-editor_css-code-selector">
        {line.slice(from, to)}
      </span>,
    );
    cursor = to;
  }
  if (cursor < line.length) {
    segments.push(
      <span key={`plain:${cursor}`} className="embed-editor_css-code-selector-unmatched">
        {line.slice(cursor)}
      </span>,
    );
  }
  return segments;
}

// A code line that is not part of a selector list: a declaration, a rule's opening
// line, or punctuation.
export function cssCodeLine(line: string): ReactNode {
  const declaration = line.match(/^(\s*)([-\w]+)(:\s*)(.*?)(;?)$/);
  if (declaration) {
    const [, spacing = '', property = '', colon = '', value = '', semicolon = ''] = declaration;
    return (
      <>
        {spacing}
        <span className="embed-editor_css-code-property">{property}</span>
        <span className="embed-editor_css-code-punctuation">{colon}</span>
        {cssTokens(value).map((token, index) => (
          <span key={`${index}:${token.kind}`} className={`cx-${token.kind}`}>
            {token.text}
          </span>
        ))}
        <span className="embed-editor_css-code-punctuation">{semicolon}</span>
      </>
    );
  }
  const brace = line.lastIndexOf('{');
  if (brace >= 0) {
    const selectorClass = line.trimStart().startsWith('@') ? 'embed-editor_css-code-context' : 'embed-editor_css-code-selector';
    return (
      <>
        <span className={selectorClass}>{line.slice(0, brace)}</span>
        <span className="embed-editor_css-code-punctuation">{'{'}</span>
      </>
    );
  }
  return <span className="embed-editor_css-code-punctuation">{line || ' '}</span>;
}

export function CssCodePreview({ view, ariaLabel }: { view: CssRuleView; ariaLabel: string }) {
  let offset = 0;
  return (
    <pre className="embed-editor_css-code-preview" aria-label={ariaLabel} tabIndex={0}>
      {view.code.split('\n').map((line, index) => {
        const from = offset;
        const to = from + line.length;
        offset = to + 1;
        const overridden = view.highlights.some((range) => range.from < to && range.to > from);
        const selectorList = view.selectorLists.some((range) => range.from < to && range.to > from);
        const matchedRanges = view.selectors.filter((range) => range.from < to && range.to > from);
        return (
          <span key={`${index}:${line}`} className={`embed-editor_css-code-line ${overridden ? 'is-overridden' : ''}`}>
            {selectorList ? cssSelectorLine(line, from, matchedRanges) : cssCodeLine(line)}
          </span>
        );
      })}
    </pre>
  );
}

export function EditableCssRule({
  rule,
  busy,
  onSave,
}: {
  readonly rule: ParsedRule;
  readonly busy: boolean;
  readonly onSave: (rule: ParsedRule, css: string) => void;
}) {
  const translate = useTranslate();
  // Flush left with a tab per level, whatever the <style> block's own indentation
  // (replaceRuleCss puts the block's indentation back on save), inside the selectors
  // and queries it is written in. Those are read-only: they may hold other rules,
  // so a change to one is not an edit of this rule. A save writes the rule alone.
  const chain = ruleChainText(rule.node);
  const sourceCss = chain.text;
  // External style-panel edits replace a clean draft, while text currently being
  // authored stays untouched. After our own autosave, draft already equals sourceCss.
  const [draft, setDraft] = useDraftOverSource(sourceCss);
  const attemptedDraftRef = useRef<string | undefined>(undefined);

  // A short pause is the commit boundary. Busy saves serialize naturally: if a
  // newer draft arrives during one write, busy clearing schedules that latest text.
  useEffect(() => {
    if (draft === sourceCss) {
      attemptedDraftRef.current = undefined;
      return;
    }
    if (busy) {
      return;
    }
    if (draft === attemptedDraftRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      attemptedDraftRef.current = draft;
      const ruleCss = ruleTextFromChain(draft, ruleChainText(rule.node));
      if (ruleCss !== undefined) {
        onSave(rule, ruleCss);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [busy, draft, onSave, rule, sourceCss]);

  return (
    <CodeEditor
      value={draft}
      language="css"
      ariaLabel={translate('styleModel.embed.query.editableCss', { rule: rule.nestedDisplay ?? rule.selectorText })}
      // A whole rule: `--` offers variables in each declaration's value. There is
      // no one property to bind the whole text to, so it has no bind dot.
      variables={{ kind: 'declarations' }}
      minHeight="100px"
      lineOverflow="scroll"
      lockedEdges={{ prefixLength: chain.prefix.length, suffixLength: chain.suffix.length }}
      onChange={setDraft}
      className="embed-editor_css-code-editor"
    />
  );
}

export type CssCodeSectionProps = {
  readonly model: RuleModel;
  readonly activeSelector: string;
  readonly visibleSelectors: readonly string[];
  readonly editableRule: ParsedRule | undefined;
  readonly busy: boolean;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onSave: (rule: ParsedRule, css: string) => void;
  /** The style attribute written as code, shown in place of the rules. */
  readonly inlineCode?: InlineCodeView | undefined;
};

export function CssCodeHeader({ open, sourceLabel, onToggle }: { readonly open: boolean; readonly sourceLabel: string; readonly onToggle: () => void }) {
  const translate = useTranslate();
  return (
    <button
      type="button"
      className="embed-editor_css-code-header embed-editor_css-code-toggle"
      aria-expanded={open}
      aria-label={open ? translate('styleModel.embed.query.codeCollapse') : translate('styleModel.embed.query.codeExpand')}
      onClick={onToggle}
    >
      <span className="embed-editor_css-code-title">{translate('styleModel.embed.query.codeTitle')}</span>
      {sourceLabel ? (
        <span className="embed-editor_css-code-source" data-tooltip={sourceLabel}>
          {sourceLabel}
        </span>
      ) : undefined}
      <span className="embed-editor_css-code-chevron" aria-hidden="true">
        <ChevronDownGlyph className="embed-editor_section-chevron" />
      </span>
    </button>
  );
}

export function CssCodeSection({ model, activeSelector, visibleSelectors, editableRule, busy, open, onToggle, onSave, inlineCode }: CssCodeSectionProps) {
  const translate = useTranslate();
  const layer = usePanelLayer();
  const rules = useMemo(() => {
    const visible = [...model.base, ...model.conditional].filter((rule) => cssRuleMatchesVisibleSelector(rule, visibleSelectors));
    const picked = activeSelector ? visible.filter((rule) => cssRuleMatchesSelector(rule, activeSelector)) : visible;
    return picked.map((rule) => cssRuleForLayer(rule, layer));
  }, [model, activeSelector, visibleSelectors, layer]);
  const view = useMemo(() => buildCssRuleView(rules), [rules]);
  const sources = useMemo(() => [...new Set(rules.map((entry) => entry.rule.embedLabel))], [rules]);
  const sourceLabel =
    inlineCode !== undefined ? translate('styleModel.embed.query.attributeSource') : activeSelector ? (editableRule?.embedLabel ?? sources.join(', ')) : '';

  return (
    <section className={`embed-editor_css-code ${open ? 'is-open' : 'is-collapsed'}`}>
      <CssCodeHeader open={open} sourceLabel={sourceLabel} onToggle={onToggle} />
      {open && inlineCode?.kind === 'branches' ? <InlineBranchPicker view={inlineCode.view} busy={busy} /> : undefined}
      {open ? (
        <div className="embed-editor_css-code-body">
          {inlineCode?.kind === 'branches' ? (
            <InlineBranchEditor view={inlineCode.view} busy={busy} />
          ) : inlineCode?.kind === 'readonly' ? (
            <>
              <p className="embed-editor_inline-writes-to">{inlineCode.reason}</p>
              <CodeBlock
                text={inlineCode.code}
                language="css"
                className="embed-editor_css-code-preview"
                label={translate('styleModel.embed.query.attributeReadOnly')}
              />
            </>
          ) : activeSelector && editableRule ? (
            <EditableCssRule key={editableRule.ruleId} rule={editableRule} busy={busy} onSave={onSave} />
          ) : view.code ? (
            <CssCodePreview view={view} ariaLabel={translate('styleModel.embed.query.matching')} />
          ) : (
            <p className="embed-editor_css-code-empty">{translate('styleModel.embed.query.noRules')}</p>
          )}
        </div>
      ) : undefined}
    </section>
  );
}

export type StyleCardProps = {
  snapshot: ElementSnapshot | undefined;
  selectedSelector: string;
  activePicked: boolean;
  /** Whether the selected element's chips have finished landing (ScanState.settled). */
  selectionSettled: boolean;
  /**
   * The selected element has no settled answer yet: a field drawn now would be the plain default
   * that the real answer then replaces. The sections keep showing what they showed, untouchable,
   * until it lands (bounded by the canvas's own deadline).
   */
  selectionAwaiting: boolean;
  cssCodeOpen: boolean;
  onToggleCssCode: () => void;
  model: RuleModel;
  resolved: ResolvedStyle;
  contexts: StyleContext[];
  contextInfos: ContextInfo[];
  context: ContextKey;
  onContext: (context: ContextKey) => void;
  /** Whether the edit target follows the canvas width or is held (contextFollow.ts), and how to change that; absent where no canvas width is known. */
  contextFollow: { readonly following: boolean; readonly onFollow: () => void; readonly onHold: () => void } | undefined;
  onAddQuery: (query: string, mode: 'wrap' | 'nest') => void;
  onRenameQuery: (from: string, to: string) => void;
  /** How many blocks in the source stylesheet each query is written in — the
   *  queries it's possible to rename from here, and how much a rename touches. */
  queryUses: Map<string, number>;
  sourceLabel: string;
  querySuggestions: QuerySuggestion[];
  selectors: MatchedSelector[];
  suggestions: SelectorSuggestion[];
  activeSelector: string;
  /** The "Inline styles" chip for the element's style attribute, when it has one (useInlineTarget.ts). */
  inline?: InlineChip | undefined;
  /** The picked chip's attribute written as code: its branches to edit, or read-only
   *  CSS with why, shown in the CSS code section in place of the rules (useInlineTarget.ts). */
  inlineCode?: InlineCodeView | undefined;
  onSelectActive: (selector: string) => void;
  onDeselect: () => void;
  onAddSelector: (selector: string, placement: ClassPlacement) => void;
  sourceValue: string;
  sourceOptions: SourceOption[];
  onSourceChange: (value: string) => void;
  /** The pinned style location, where the host has one (usePinnedSource.ts); absent draws no pins. */
  sourcePin?: SourcePinView | undefined;
  sourceNote: string | undefined;
  nativeStyleName: string | undefined;
  /** Still fetching embeds — show a spinner in place of the source picker. */
  loading: boolean;
  /** Still working out which selectors style this element — the well says so
   *  rather than reading as "none". */
  resolving: boolean;
  busy: boolean;
  pending: boolean;
  /** Settles once the save and the model rebuild behind it are done; undefined when nothing waits (EditorBasics.ts SetProp). */
  setProp: SetProp;
  clearProp: (prop: string | string[]) => Promise<void>;
  liveSetProp: LiveSetProp;
  /** The picker's hover preview: shown on the canvas, never written (connectFieldHelpers' PreviewProp). */
  previewProp: PreviewProp;
  onSelectSelector: (selector: string, prop?: string) => void;
  onAdd: (prop: string, value: string, important: boolean) => void;
  onSaveCssRule: (rule: ParsedRule, css: string) => void;
  onRemoveRule: (rule: ParsedRule) => void;
};
