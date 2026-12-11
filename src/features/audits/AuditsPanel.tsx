// The Audits panel, kept quiet: a title with a count, refresh and ⋯ (search,
// ignored findings, send all to AI); a category dropdown beside a "Site · This
// page" switch (the whole site unless the person chose this page, per project); and
// one flat list of rules, High first, each a single line — an icon tinted by
// severity, the title, a muted count. A rule opens to one sentence of why and
// its occurrences: the page or component and the element's tag. Clicking an
// occurrence goes to the element (opens its file, selects it as the Navigator
// does, scrolls to it and flashes it); Fix, AI and ⋯ appear on hover. Line
// numbers and raw attribute text stay in the row's tooltip. When safe fixes
// exist, a slim row at the top applies them. Fixes preview their code first.
// Silence (an occurrence's ⋯) asks how far it reaches, just this spot, the whole file or the check everywhere, with an
// optional reason (SilenceDialog.tsx); Stacki's own checks keep it in the tracked `.stacki/audits.json`, the project's
// tools in their own disable comments or config (lint/LintSilenceDialog.tsx). A toast offers Undo. The "Silenced" chip
// lists everything kept quiet, whoever silenced it, each with Restore (SilencedList.tsx).
// The project's own ESLint, Stylelint and Lighthouse CI audits list beside Stacki's (lint/, docs/lint-audits.md); "Add audit"
// at the end of the list offers their recommended audits. Any built-in rule's ⋯ turns its check off: the row slides out (at
// once under reduced motion), a toast offers Undo, and the check waits in the collapsed "Turned off (N)" group at the bottom
// (TurnedOffGroup.tsx) with its switch. A project that still holds the retired custom audits is told once that they no
// longer run (retiredCustomAudits.ts).
import { assert } from '../../../shared/core/assert';
import { createContext, useContext, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { PageNode } from '../../../shared/page/pageNode';
import { nodeAt } from '../../../shared/page/auditTrace';
import { describeNode } from '../../ui/navigatorLabel';
import { AUDIT_PRIORITIES, type AuditCheckId, type AuditFinding, type AuditPriority, type AuditRuleGroup } from '../../../shared/page/auditFindings';
import { brokenLink, copyNumbers, ignoresWithout, namedRoutes, nodeWords, placeKind, routesUsing } from './auditPlaces';
import { auditPrompt, promptBatches, AUDIT_PROMPT_FINDINGS_MAX } from '../../../shared/page/auditPrompt';
import { linkFix, relinkTarget } from '../../../shared/page/auditRepairs';
import { agentTask } from '../../../shared/properties/agentTask';
import { ignoreReasons, type IgnoredFinding } from '../../../shared/properties/auditIgnoreList';
import {
  withIgnore,
  withIgnoredPage,
  withoutAnyIgnores,
  withoutIgnore,
  withoutIgnoredPage,
  type AuditIgnore,
  type AuditIgnoredPage,
  type AuditIgnores,
} from '../../../shared/properties/auditIgnores';
import { dismissErrorToast, reportActionToast } from '../../ui/errorNotices';
import { agentTaskMessage, requestAgentTask } from '../../lib/agentTasks';
import { CodeBlock } from '../../ui/CodeBlock';
import { ErrorToast } from '../../ui/ErrorToast';
import Dropdown from '../../ui/Dropdown';
import MoreMenu from '../../ui/MoreMenu';
import { SearchField } from '../../ui/SearchField';
import { CheckIcon, ChevronRightIcon, DropletIcon, ElementComponentIcon, FileIcon, PagePanelIcon, RefreshIcon, SparkleIcon, TextIcon } from '../../ui/Icons';
import { elementIcon } from '../../ui/ElementIcons';
import { AUDIT_ICONS, AccessibilityIcon, GaugeIcon, StarIcon } from './AuditIcons';
import { useRetiredCustomAuditsNotice } from './retiredCustomAudits';
import { applyFixes, type FixDeps } from './auditFixes';
import type { AuditScope } from './auditScope';
import { SegmentedTabs } from '../../ui/SegmentedTabs';
import { changeAuditIgnores } from './auditsBridge';
import { allFindings, auditState, updateAuditState, useAuditState } from './auditStore';
import { useFormat, useTranslate, useTranslateDescribed } from '../../lib/i18n/useTranslate';
import { useAuditText, type AuditText } from './useAuditText';
import { ENGLISH_TRANSLATE } from '../../../shared/properties/i18n/englishTranslator';
import type { MessageKey, Translator } from '../../../shared/properties/i18n/messageRef';
import { SilencedList, silencedCount } from './SilencedList';
import { SilenceDialog, type SilenceScope } from './SilenceDialog';
import { FindReplace } from './FindReplace';
import { FixesInfo } from './FixesInfo';
import { GrowingRows } from './GrowingRows';
import { PerformanceBar } from './PerformanceBar';
import { AUDIT_FILTERS, auditView, parseAuditFilter, type AuditFilter, type BuiltinAuditFilter } from './auditView';
import type { AuditCodeTarget } from './codeTarget';
import './audits.css';
import { PanelHeader } from '../../ui/PanelHeader';
import { prefersReducedMotion } from '../../ui/segmentIndicator';
import { AddAuditButton } from './AddAuditButton';
import { TurnedOffGroup } from './TurnedOffGroup';
import { activeFindings, turnedOffAudits, withAuditSwitched, type AuditSwitchState } from './auditSwitches';
import { openExternalURL } from '../../ipc/appBridge';
import { allLintFindings, allLintSilences, lintAuditsState, useLintAuditsState } from './lint/lintAuditsStore';
import { LintSilenceDialog, type LintSilenceTarget } from './lint/LintSilenceDialog';
import { quickLintChange, restoredSeverity, unsilenceOperation } from './lint/lintSilenceActions';
import { goToLintFinding } from './lint/lintGo';
import { LintRuleRow, type LintRowActions } from './lint/LintRuleRow';
import { LintToolsSection } from './lint/LintToolsSection';
import { rerunLighthouse, useFirstLighthouseRun } from './lint/useLintAuditRunner';
import { LINT_ONLY_CATEGORIES, LINT_ONLY_FILTERS, lintView, type LintRuleGroup, type LintView } from './lint/lintView';
import type { LintAudit, LintSilence, LintTool } from '../../../shared/properties/lintAudits/lintAuditsTypes';
import { RecommendedPicker } from './lint/RecommendedPicker';
import { useLintChange } from './lint/useLintChange';
import { pagePath, toolName } from './lint/lintText';
import './lint/lint.css';

type Toast = (message: string, kind?: 'info' | 'success' | 'error') => void;

export interface AuditsPanelProps {
  readonly project: { readonly path: string; readonly name: string };
  /** What a fix writes through, read when a fix is applied so it sees the page as it is then. */
  readonly fixDeps: () => FixDeps;
  /**
   * Opens the file; with a path, selects that element, scrolls to it and flashes it; with a prop, shows its field in Settings;
   * with code, also opens the code window at that declaration's line. For a component or layout, `routes` are the pages it
   * shows on: the canvas shows one of them behind it, so the element is there to outline.
   */
  readonly onReveal: (file: string, path: readonly number[] | undefined, prop: string | undefined, code?: AuditCodeTarget, routes?: readonly string[]) => void;
  /** Outlines the element on the canvas while the pointer is on its occurrence; undefined clears it. */
  readonly onHover: (file: string, path: readonly number[] | undefined) => void;
  /** Starts a new page at `route`, for a link that points nowhere yet. */
  readonly onCreatePage: (route: string) => void;
  /** The project's static routes, for "Change link…". */
  readonly routes: readonly string[];
  readonly showToast: Toast;
  /** What Performance measures: the dev server, the open page's route and every static page. */
  readonly measure: () => {
    readonly projectPath: string;
    readonly devUrl: string | undefined;
    readonly current: MeasureTarget | undefined;
    readonly pages: readonly MeasureTarget[];
  };
  /** Every page of the project, templates (`/blog/[slug]`) included: where a measured address goes. */
  readonly pages: () => readonly { readonly route: string; readonly file: string }[];
  /** The files Find & replace searches: the open one, and every page and component. */
  readonly sources: () => { readonly current: SearchSource | undefined; readonly all: readonly SearchSource[] };
  /** Opens Settings on the Audits tab: on `tool`'s tab when a tool's row asks. */
  readonly onConfigure: (tool?: LintTool) => void;
}

export interface SearchSource {
  /** Absolute, as readPage takes it. */
  readonly path: string;
  /** Project-relative. */
  readonly file: string;
}

export interface MeasureTarget {
  readonly route: string;
  readonly file: string;
}

interface ShownRule extends AuditRuleGroup {
  readonly priority: AuditPriority;
}

/**
 * The row the person last went to (findingRowKey), kept by the panel so it stays marked while the list redraws or the
 * filter changes. Keyed by place, not text: two declarations can read the same.
 */
const ActiveRowContext = createContext<{ readonly key: string | undefined; readonly pick: (key: string) => void }>({ key: undefined, pick: () => undefined });

// Oxlint is added from Settings → Audits, where its Vite-only setup is explained; this card offers the tools every project can have.
const PANEL_PICKER_TOOLS: readonly LintTool[] = ['eslint', 'stylelint', 'lighthouse'];
export default function AuditsPanel(props: AuditsPanelProps) {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const state = useAuditState();
  useFirstLighthouseRun(props.project.path);
  const [filter, setFilter] = useState<AuditFilter>(() => storedFilter(props.project.path));
  const [search, setSearch] = useState('');
  const [showIgnored, setShowIgnored] = useState(false);
  const [searching, setSearching] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [activeRow, setActiveRow] = useState<string | undefined>(undefined);
  const reasons = ignoreReasons(allFindings(state), state.ignores.value);
  const ignoredIds: ReadonlySet<string> = new Set(reasons.keys());
  const [silencedView, setSilencedView] = useState(false);
  // The finding whose Silence dialog is open: one of Stacki's checks, or one of the project's tools.
  const [silencing, setSilencing] = useState<
    { readonly kind: 'builtin'; readonly finding: AuditFinding } | { readonly kind: 'lint'; readonly target: LintSilenceTarget } | undefined
  >(undefined);
  // Rules whose audit is being turned off: they play their leaving animation before the write takes them out.
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const view = auditView({
    // Only active audits: a check turned off leaves the list and the header count at once, not after the next run.
    findings: activeFindings(allFindings(state), state.ignores.value),
    ignored: ignoredIds,
    filter,
    search,
    showIgnored,
  });
  useRetiredCustomAuditsNotice(props.project.path, state.ignores.value);
  // The project's own ESLint, Stylelint and Lighthouse CI findings, beside Stacki's own (docs/lint-audits.md).
  const lint = useLintAuditsState();
  const lintTools = lint.status.kind === 'ready' ? lint.status.status.tools : [];
  const lintShown = lintView({ findings: allLintFindings(lint), tools: lintTools, filter, search });
  const [picking, setPicking] = useState(false);
  const lintChange = useLintChange(props.project.path);
  const lintActions = useLintRowActions(props, lintChange.change, (target) => setSilencing({ kind: 'lint', target }));
  const lintSilences = allLintSilences(lint);
  const recommendable = lintTools.some((tool) => tool.recommended.some((entry) => entry.state === 'available'));
  const [findOpen, setFindOpen] = useState(false);
  const rules: readonly ShownRule[] = view.groups.flatMap((group) => group.rules.map((rule) => ({ ...rule, priority: group.priority })));
  const toggle = (check: string): void =>
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(check)) {
        next.add(check);
      }
      return next;
    });
  const actions: Actions = {
    busy,
    fix: async (targets, label) => {
      setBusy(true);
      try {
        const outcome = await applyFixes(targets, props.fixDeps(), label);
        const [failure] = outcome.failures;
        if (failure === undefined) {
          props.showToast(
            outcome.fixed === 1 ? translate('auditsUi.fixed.one') : translate('auditsUi.fixed.many', { fixed: outcome.fixed, count: outcome.files }),
            'success',
          );
        } else {
          props.showToast(`${failure.file.split('/').pop() ?? failure.file}: ${translateDescribed(failure)}`, 'error');
        }
      } catch (error: unknown) {
        props.showToast(error instanceof Error ? error.message : String(error), 'error');
      } finally {
        setBusy(false);
        updateAuditState((current) => ({ ...current, request: current.request + 1 }));
      }
    },
    handOff: async (targets) => {
      const [batch] = promptBatches(targets);
      if (batch === undefined) {
        return;
      }
      const { message, kind } = agentTaskMessage(
        await requestAgentTask(agentTask({ ...auditPrompt(batch, props.project.name), surface: 'auditFix' })),
        translate,
      );
      const rest = targets.length - batch.length;
      props.showToast(rest > 0 ? translate('auditsUi.handOff.partial', { message, count: AUDIT_PROMPT_FINDINGS_MAX }) : message, kind);
    },
    silence: (finding) => setSilencing({ kind: 'builtin', finding }),
    ignorePage: (file, reason) => silenceFile(props, translate, file, reason),
    unignorePage: async (file) => void (await writeIgnores(props, translate, (value) => withoutIgnoredPage(value, file))),
    unignoreIds: async (ids) => void (await writeIgnores(props, translate, (value) => ids.reduce(withoutIgnore, value))),
    unignoreAll: async () => void (await writeIgnores(props, translate, withoutAnyIgnores)),
    restore: async (finding) => void (await writeIgnores(props, translate, (value) => ignoresWithout(value, finding, allFindings(auditState())))),
    ignoredOf: (finding) => reasons.get(finding.id),
    turnOff: async (check) => {
      setLeaving((current) => new Set([...current, check]));
      await leaveDelay();
      const saved = await switchAudit(props, translate, check, 'off');
      setLeaving((current) => new Set([...current].filter((entry) => entry !== check)));
      if (saved) {
        undoToast(translate('auditsUi.off.toast'), translate, () => switchAudit(props, translate, check, 'on'));
      }
    },
  };
  const open = view.shown.filter((finding) => !ignoredIds.has(finding.id));
  const silenced = silencedCount({ ignores: state.ignores.value, silences: lintSilences, tools: lintTools, checksOff: turnedOffAudits(state.ignores.value) });
  const fixes = view.fixable.length;
  return (
    <div className="panel-section grow audits-panel">
      <PanelHeader
        titleClassName="audits-heading"
        title={
          <>
            {translate('auditsUi.title')}
            {view.counts.all + lintShown.counts.all > 0 && (
              <span className="audits-pill" data-tooltip={state.scope === 'page' ? translate('auditsUi.pill.pageTitle') : translate('auditsUi.pill.siteTitle')}>
                {state.scope === 'page'
                  ? translate('auditsUi.pill.page', { count: view.counts.all + lintShown.counts.all })
                  : view.counts.all + lintShown.counts.all}
              </span>
            )}
          </>
        }
        actions={
          <>
            <button
              className="ghost"
              aria-label={translate('auditsUi.again')}
              data-tooltip={translate('auditsUi.again')}
              disabled={state.running}
              onClick={() => {
                // Every audit, Lighthouse CI included; the other bumps of `request` (a fix, a switch) leave it be.
                updateAuditState((current) => ({ ...current, request: current.request + 1 }));
                rerunLighthouse(props.project.path, translate);
              }}
            >
              <RefreshIcon size={14} className={state.running ? 'audits-spin' : undefined} />
            </button>
            <MoreMenu
              title={translate('auditsUi.options')}
              width={200}
              items={[
                {
                  label: searching ? translate('auditsUi.menu.hideSearch') : translate('auditsUi.searchFindings'),
                  onSelect: () => setSearching((value) => !value),
                },
                { label: findOpen ? translate('auditsUi.menu.closeFind') : translate('auditsUi.menu.find'), onSelect: () => setFindOpen((value) => !value) },
                { label: translate('auditsUi.menu.configure'), onSelect: () => props.onConfigure() },
                recommendable && { label: translate('auditsUi.lint.addRecommendedMenu'), onSelect: () => setPicking(true) },
                {
                  label: showIgnored ? translate('auditsUi.menu.hideSilenced') : translate('auditsUi.menu.showSilenced', { count: view.ignoredCount }),
                  disabled: view.ignoredCount === 0 && !showIgnored,
                  onSelect: () => setShowIgnored((value) => !value),
                },
                open.length > 0 && { label: translate('auditsUi.menu.sendAll'), icon: <SparkleIcon size={12} />, onSelect: () => void actions.handOff(open) },
              ]}
            />
          </>
        }
      />
      <div className="audits-toolbar">
        <Dropdown<AuditFilter>
          ariaLabel={translate('auditsUi.category')}
          className="audits-category"
          menuWidthMin={200}
          value={filter}
          options={[
            ...AUDIT_FILTERS.map((value) => ({
              value,
              label: `${translate(FILTER_LABELS[value])}${view.counts[value] + lintShown.counts[value] > 0 ? `  ${view.counts[value] + lintShown.counts[value]}` : ''}`,
              icon: <FilterIcon filter={value} />,
            })),
            // The project's tools' own categories that no built-in one holds (code, best practices), while they report something.
            ...lintCategoryOptions(lintShown, filter, translate),
          ]}
          onChange={(value) => {
            setFilter(value);
            storeFilter(props.project.path, value);
          }}
        />
        {/* Site · This page and Ignored travel together: when the row is too narrow for all three controls the group drops under the menu. */}
        <div className="audits-filters">
          <SegmentedTabs<PanelScope>
            label={translate('auditsUi.scope.label')}
            className={{ track: 'audits-scope' }}
            value={state.scope === 'page' ? 'page' : 'site'}
            tabs={[
              { value: 'site', label: translate('auditsUi.scope.site') },
              { value: 'page', label: translate('auditsUi.scope.page') },
            ]}
            onPick={(scope) => updateAuditState((current) => ({ ...current, scope }))}
          />
          <button
            className={`audits-pill-toggle ${silencedView ? 'on' : ''}`}
            role="switch"
            aria-checked={silencedView}
            onClick={() => setSilencedView((value) => !value)}
          >
            {silencedView && <CheckIcon size={11} />}
            {translate('auditsUi.silenced.chip')}
            {silenced > 0 && <span className="audits-count">{silenced}</span>}
          </button>
        </div>
        {searching && <SearchField label={translate('auditsUi.searchFindings')} value={search} onChange={setSearch} />}
      </div>
      {state.running && state.report === undefined && state.progress !== undefined && (
        <p className="audits-progress" role="status">
          {translate(state.progress.stage === 'files' ? 'auditsUi.progress.files' : 'auditsUi.progress.pages', {
            done: state.progress.done,
            total: state.progress.total,
          })}
        </p>
      )}
      <ActiveRowContext.Provider value={{ key: activeRow, pick: setActiveRow }}>
        <div className="audits-list">
          {silencedView && (
            <SilencedList
              findings={allFindings(state)}
              ignores={state.ignores.value}
              actions={actions}
              silences={lintSilences}
              tools={lintTools}
              checksOff={turnedOffAudits(state.ignores.value)}
              onGo={(silence) => lintActions.goSilence(silence)}
              onRestore={(silence, title) => void restoreSilence(props, translate, silence, title)}
              onRestoreRule={(audit, title) => void restoreRule(props, translate, lintChange.change, audit, title)}
              onTurnOn={(check) => void switchAudit(props, translate, check, 'on')}
            />
          )}
          {!silencedView && findOpen && (
            <FindReplace
              project={props.project}
              fixDeps={props.fixDeps}
              onReveal={props.onReveal}
              showToast={props.showToast}
              sources={props.sources}
              onClose={() => setFindOpen(false)}
            />
          )}
          {!silencedView && filter === 'performance' && <PerformanceBar measure={props.measure} />}
          {!silencedView && fixes > 0 && (
            <div className="audits-ready">
              <span className="audits-ready-lead">
                <span className="audits-ready-text" data-tooltip={translate('auditsUi.fixesReady', { count: fixes })}>
                  {translate('auditsUi.fixesReady', { count: fixes })}
                </span>
                <FixesInfo plan={view.fixPlan} onGo={(finding) => props.onReveal(finding.file, finding.element?.path ?? fixTarget(finding), finding.prop)} />
              </span>
              <button className="audits-apply" disabled={busy} onClick={() => void actions.fix(view.fixable, translate('auditsUi.fixAllLabel'))}>
                {translate('ui.apply')}
              </button>
            </div>
          )}
          {(silencedView ? [] : byPriority(rules, lintShown)).map((entry) =>
            entry.kind === 'builtin' ? (
              <RuleRow
                key={entry.rule.key}
                rule={entry.rule}
                open={expanded.has(entry.rule.key)}
                onToggle={() => toggle(entry.rule.key)}
                leaving={leaving.has(entry.rule.check)}
                actions={actions}
                panel={props}
              />
            ) : (
              <LintRuleRow
                key={entry.rule.key}
                rule={entry.rule}
                open={expanded.has(entry.rule.key)}
                onToggle={() => toggle(entry.rule.key)}
                actions={lintActions}
              />
            ),
          )}
          {!silencedView && rules.length === 0 && lintShown.shownCount === 0 && filter !== 'performance' && (
            <EmptyState filtered={view.counts.all + lintShown.counts.all > 0} />
          )}
          {!silencedView && rules.length === 0 && lintShown.shownCount === 0 && filter === 'performance' && <SpeedClear />}
          {!silencedView && (
            <div className="audits-list-end">
              <LintToolsSection
                projectPath={props.project.path}
                emptyCard="card"
                onConfigureTool={props.onConfigure}
                onOpenFile={(file) => props.onReveal(file, undefined, undefined, { tag: 'file', line: 1 })}
              />
              {recommendable && <AddAuditButton onPick={() => setPicking(true)} />}
              <TurnedOffGroup
                projectPath={props.project.path}
                checks={turnedOffAudits(state.ignores.value)}
                onTurnOn={(check) => void switchAudit(props, translate, check, 'on')}
              />
            </div>
          )}
        </div>
      </ActiveRowContext.Provider>
      {picking && <RecommendedPicker projectPath={props.project.path} tools={PANEL_PICKER_TOOLS} onClose={() => setPicking(false)} />}
      {lintChange.dialog}
      {silencing?.kind === 'builtin' && (
        <BuiltinSilenceDialog finding={silencing.finding} actions={actions} panel={props} onClose={() => setSilencing(undefined)} />
      )}
      {silencing?.kind === 'lint' && (
        <LintSilenceDialog
          projectPath={props.project.path}
          target={silencing.target}
          onTurnOff={() => {
            const { finding, title } = silencing.target;
            lintActions.turnOff({ tool: finding.tool, ruleId: finding.ruleId, title });
          }}
          onClose={() => setSilencing(undefined)}
        />
      )}
    </div>
  );
}

/** One row of the list: a built-in rule, or a rule of the project's own tools. */
type ListedRule = { readonly kind: 'builtin'; readonly rule: ShownRule } | { readonly kind: 'lint'; readonly rule: LintRuleGroup };

/** Stacki's rules and the tools' rules as one list, High first: under each priority, Stacki's own, then the tools'. */
function byPriority(rules: readonly ShownRule[], lint: LintView): readonly ListedRule[] {
  return AUDIT_PRIORITIES.flatMap((priority) => [
    ...rules.filter((rule) => rule.priority === priority).map((rule) => ({ kind: 'builtin' as const, rule })),
    ...lint.groups[priority].map((rule) => ({ kind: 'lint' as const, rule })),
  ]);
}

/** The dropdown rows of the tools' categories no built-in one holds: listed while they report something, or while chosen. */
function lintCategoryOptions(lint: LintView, filter: AuditFilter, translate: Translator) {
  return LINT_ONLY_CATEGORIES.flatMap((category) => {
    const value = LINT_ONLY_FILTERS[category];
    const count = lint.lintCategories.find((entry) => entry.category === category)?.count ?? 0;
    if (count === 0 && filter !== value) {
      return [];
    }
    const name = translate(category === 'code' ? 'auditsUi.lint.category.code' : 'auditsUi.lint.category.bestPractices');
    return [{ value, label: `${name}${count > 0 ? `  ${count}` : ''}`, icon: <FilterIcon filter={value} /> }];
  });
}

/**
 * What a lint rule's row does: go to a finding (or to a silence's place), silence one, open the tool's docs, turn the
 * rule off (after its dry run), open Settings.
 */
function useLintRowActions(
  props: AuditsPanelProps,
  change: ReturnType<typeof useLintChange>['change'],
  onSilence: (target: LintSilenceTarget) => void,
): LintRowActions & { readonly goSilence: (silence: LintSilence) => void } {
  const translate = useTranslate();
  const go = (finding: Parameters<LintRowActions['go']>[0]): void =>
    void goToLintFinding(finding, {
      projectPath: props.project.path,
      onReveal: (file, path, prop, code) => props.onReveal(file, path, prop, code),
      pages: props.pages,
      onPageMissing: (page) => props.showToast(translate('auditsUi.lint.pageMissing', { page: pagePath(page) }), 'info'),
    });
  return {
    go,
    goSilence: (silence) =>
      go({
        tool: silence.tool,
        ruleId: silence.ruleId ?? silence.tool,
        severity: 'warning',
        message: '',
        file: silence.file,
        line: silence.fromLine,
        fixable: false,
        category: silence.tool === 'stylelint' ? 'css' : 'code',
        icon: 'braces',
      }),
    silence: (finding, title) => onSilence({ finding, title }),
    openDocs: (url) => void openExternalURL(url).catch((error: unknown) => props.showToast(error instanceof Error ? error.message : String(error), 'error')),
    turnOff: (rule) =>
      void change({
        operation: { kind: 'set-severity', tool: rule.tool, ruleId: rule.ruleId, severity: 'off' },
        title: translate('auditsUi.lint.off.title', { title: rule.title }),
        summary: translate('auditsUi.lint.off.summary', { tool: toolName(rule.tool) }),
        applyLabel: translate('auditsUi.lint.off.apply'),
        done: translate('auditsUi.lint.off.done', { title: rule.title }),
      }),
    configure: () => props.onConfigure(),
  };
}

export interface Actions {
  readonly busy: boolean;
  readonly fix: (targets: readonly AuditFinding[], label: string) => Promise<void>;
  readonly handOff: (targets: readonly AuditFinding[]) => Promise<void>;
  /** Opens the Silence dialog for the finding: this spot, its whole file or its check everywhere, with a reason. */
  readonly silence: (finding: AuditFinding) => void;
  /** Every finding in `file`, of every check, silenced with one entry; a toast offers Undo. True once saved. */
  readonly ignorePage: (file: string, reason: string | undefined) => Promise<boolean>;
  /** Removes the whole-page entry; findings ignored one by one stay ignored. */
  readonly unignorePage: (file: string) => Promise<void>;
  readonly unignoreIds: (ids: readonly string[]) => Promise<void>;
  readonly unignoreAll: () => Promise<void>;
  readonly restore: (finding: AuditFinding) => Promise<void>;
  /** Whether the finding is ignored, and the note behind it when someone left one. */
  readonly ignoredOf: (finding: AuditFinding) => IgnoredFinding | undefined;
  /** Turns a check off: its row leaves, the write is made, and a toast offers Undo. */
  readonly turnOff: (check: AuditCheckId) => Promise<void>;
}

/** How long a rule takes to leave the list when its audit is turned off (audits.css `audits-rule-leave`). */
export const RULE_LEAVE_MS = 180;

// The leaving animation's length, or nothing under reduced motion, where the row goes at once.
function leaveDelay(): Promise<void> {
  if (prefersReducedMotion()) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, RULE_LEAVE_MS));
}

// Switches one check on or off in one write and audits again, so a check turned back on finds its places at once.
async function switchAudit(props: AuditsPanelProps, translate: Translator, check: AuditCheckId, state: AuditSwitchState): Promise<boolean> {
  const saved = await writeIgnores(props, translate, (value) => withAuditSwitched(value, check, state));
  if (saved) {
    updateAuditState((current) => ({ ...current, request: current.request + 1 }));
  }
  return saved;
}

/** How long the Undo toast stays up before it goes by itself. */
const UNDO_TOAST_MS = 8_000;

// Silences `findings` in one write and, once it is saved, offers to put back exactly what the
// file held for them before: no entry, or the entry (and reason) one of them already had.
async function ignoreFindings(props: AuditsPanelProps, translate: Translator, findings: readonly AuditFinding[], reason: string | undefined): Promise<boolean> {
  assert(findings.length > 0, 'ignoreFindings: something to silence');
  const ids = new Set(findings.map((finding) => finding.id));
  const before = auditState().ignores.value.ignored.filter((entry) => ids.has(entry.id));
  assert(before.length <= ids.size, 'ignoreFindings: at most one entry per id');
  const saved = await writeIgnores(props, translate, (value) => findings.reduce((file, finding) => withIgnore(file, { id: finding.id, reason }), value));
  if (saved) {
    const message = findings.length === 1 ? translate('auditsUi.silence.doneOne') : translate('auditsUi.silence.doneMany');
    undoToast(message, translate, () => writeIgnores(props, translate, (value) => findingsRestored(value, ids, before)));
  }
  return saved;
}

// Silences every finding in `file`, of every check, with one entry; Undo puts back the entry it had, or none.
async function silenceFile(props: AuditsPanelProps, translate: Translator, file: string, reason: string | undefined): Promise<boolean> {
  const before = auditState().ignores.value.ignoredPages.find((entry) => entry.file === file);
  const saved = await writeIgnores(props, translate, (value) => withIgnoredPage(value, { file, reason }));
  if (saved) {
    undoToast(translate('auditsUi.silence.doneFile'), translate, () => writeIgnores(props, translate, (value) => pageRestored(value, file, before)));
  }
  return saved;
}

// Takes one disable comment's rule back out of the code, at once, with Undo.
async function restoreSilence(props: AuditsPanelProps, translate: Translator, silence: LintSilence, title: string): Promise<void> {
  await quickLintChange(props.project.path, unsilenceOperation(silence), translate('auditsUi.silence.restored', { title }), translate);
}

// Turns a rule silenced everywhere back on, at its recommended severity or Warning, with Undo. A config that must first
// read Stacki's file goes through the plan dialog, which asks for that step.
async function restoreRule(
  props: AuditsPanelProps,
  translate: Translator,
  change: ReturnType<typeof useLintChange>['change'],
  audit: LintAudit,
  title: string,
): Promise<void> {
  const status = lintAuditsState().status;
  const tools = status.kind === 'ready' ? status.status.tools : [];
  const recommended = tools.find((tool) => tool.tool === audit.tool)?.recommended ?? [];
  const operation = { kind: 'set-severity', tool: audit.tool, ruleId: audit.ruleId, severity: restoredSeverity(audit, recommended) } as const;
  const done = translate('auditsUi.silence.restored', { title });
  if ((await quickLintChange(props.project.path, operation, done, translate)) === 'needs-wiring') {
    await change({ operation, title: translate('auditsUi.silence.restoreTitle', { title }), applyLabel: translate('auditsUi.silence.restore'), done });
  }
}

// The Silence dialog for one of Stacki's own checks: this finding, every check in its file, or the check turned off.
// Kept in `.stacki/audits.json` (a check turned off keeps no reason).
function BuiltinSilenceDialog(props: {
  readonly finding: AuditFinding;
  readonly actions: Actions;
  readonly panel: AuditsPanelProps;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const auditText = useAuditText();
  const { finding } = props;
  const file = finding.file.split('/').pop() ?? finding.file;
  const note = <p className="lint-plan-summary">{translate('auditsUi.silence.keptIn', { file: '.stacki/audits.json' })}</p>;
  return (
    <SilenceDialog
      subject={auditText.checkTitle(finding.check)}
      place={file}
      choices={[
        {
          scope: 'spot',
          label: translate('auditsUi.silence.scope.spot'),
          hint: translate('auditsUi.silence.hint.spotBuiltin', { file }),
          unavailable: undefined,
          reason: 'kept',
        },
        {
          scope: 'file',
          label: translate('auditsUi.silence.scope.fileAll'),
          hint: translate('auditsUi.silence.hint.fileBuiltin', { file }),
          unavailable: undefined,
          reason: 'kept',
        },
        {
          scope: 'everywhere',
          label: translate('auditsUi.silence.scope.everywhere'),
          hint: translate('auditsUi.silence.hint.everywhereBuiltin'),
          unavailable: undefined,
          reason: 'not-kept',
        },
      ]}
      preview={(scope: SilenceScope) => (scope === 'everywhere' ? undefined : note)}
      onSilence={async (scope, reason) => {
        switch (scope) {
          case 'spot':
            return ignoreFindings(props.panel, translate, [finding], reason);
          case 'file':
            return props.actions.ignorePage(finding.file, reason);
          case 'everywhere':
            await props.actions.turnOff(finding.check);
            return true;
          default: {
            const exhaustive: never = scope;
            return exhaustive;
          }
        }
      }}
      onClose={props.onClose}
    />
  );
}

/** The file with the entries for `ids` back to `before`: removed, then the ones that were there re-added. */
export function findingsRestored(value: AuditIgnores, ids: ReadonlySet<string>, before: readonly AuditIgnore[]): AuditIgnores {
  const cleared = [...ids].reduce(withoutIgnore, value);
  const restored = before.reduce(withIgnore, cleared);
  assert(restored.ignored.length <= value.ignored.length, 'findingsRestored: undo never adds entries');
  return restored;
}

/** The file with the page entry for `file` back to `before`: none, or the entry it had. */
export function pageRestored(value: AuditIgnores, file: string, before: AuditIgnoredPage | undefined): AuditIgnores {
  const cleared = withoutIgnoredPage(value, file);
  return before === undefined ? cleared : withIgnoredPage(cleared, before);
}

// A success toast with Undo. A toast with an action stays until it is used or dismissed, so this
// one is dismissed after a while: an Undo offered long after the click would surprise.
function undoToast(message: string, translate: Translator, undo: () => Promise<boolean>): void {
  const id = reportActionToast(message, 'success', [{ label: translate('menu.edit.undo'), run: async () => void (await undo()) }]);
  if (id !== undefined) {
    setTimeout(() => dismissErrorToast(id), UNDO_TOAST_MS);
  }
}

// Speed with nothing to fix: said positively once a measurement has finished, and nothing while one runs.
function SpeedClear() {
  const translate = useTranslate();
  const performance = useAuditState().performance;
  if (performance.running || performance.results.length === 0) {
    return undefined;
  }
  return (
    <p className="audits-note audits-clean">
      <CheckIcon size={12} /> {translate('auditsUi.speedClear')}
    </p>
  );
}

// Nothing to list: why, in one muted line. A failed audit is a toast; the ordinary empty line stays, so nothing is appended.
function EmptyState({ filtered }: { readonly filtered: boolean }) {
  const problem = useAuditState().problem;
  return (
    <>
      <ErrorToast message={problem} />
      <EmptyLine filtered={filtered} />
    </>
  );
}

function EmptyLine({ filtered }: { readonly filtered: boolean }) {
  const translate = useTranslate();
  const { formatDate } = useFormat();
  const state = useAuditState();
  const report = state.report;
  if (report === undefined) {
    return <p className="audits-note">{state.running ? translate('auditsUi.empty.auditing') : translate('auditsUi.empty.open')}</p>;
  }
  if (filtered) {
    return <p className="audits-note">{translate('auditsUi.empty.nothing')}</p>;
  }
  const time = formatDate(report.checkedAt, { hour: 'numeric', minute: '2-digit' });
  return (
    <p className="audits-note audits-clean">
      <CheckIcon size={12} /> {translate(report.rendered.tag === 'offline' ? 'auditsUi.empty.cleanOffline' : 'auditsUi.empty.clean', { time })}
    </p>
  );
}

/** Writes the changed ignores; true once they are saved, false after a failure the person was told about. */
async function writeIgnores(props: AuditsPanelProps, translate: Translator, change: (value: AuditIgnores) => AuditIgnores): Promise<boolean> {
  const base = auditState().ignores;
  try {
    change(base.value);
  } catch (error: unknown) {
    props.showToast(error instanceof Error ? error.message : String(error), 'error');
    return false;
  }
  const saved = await changeAuditIgnores(props.project.path, base, change);
  if (saved.ok) {
    updateAuditState((current) => ({ ...current, ignores: saved.value }));
    return true;
  }
  props.showToast(translate('auditsUi.silence.writeFailed', { error: saved.error }), 'error');
  return false;
}

function activateOnKey(activate: () => void): (event: KeyboardEvent) => void {
  return (event) => {
    if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      activate();
    }
  };
}

function RuleRow(props: {
  readonly rule: ShownRule;
  readonly open: boolean;
  readonly leaving: boolean;
  readonly onToggle: () => void;
  readonly actions: Actions;
  readonly panel: AuditsPanelProps;
}) {
  const { rule } = props;
  const auditText = useAuditText();
  const Icon = AUDIT_ICONS[rule.check];
  const title = auditText.checkTitle(rule.check);
  const files = byFile(rule.findings);
  const report = useAuditState().report;
  const trees = report?.trees;
  return (
    <div className={`audits-rule ${props.open ? 'open' : ''} ${props.leaving ? 'leaving' : ''}`} aria-hidden={props.leaving ? true : undefined}>
      <div
        className="list-item audits-row"
        role="button"
        tabIndex={0}
        aria-expanded={props.open}
        onClick={props.onToggle}
        onKeyDown={activateOnKey(props.onToggle)}
      >
        <span className={`icon audits-icon audits-${rule.priority}`}>
          <Icon size={14} />
        </span>
        <span className="label audits-title" data-tooltip={title}>
          {title}
        </span>
        <span className="audits-count">{rule.findings.length}</span>
        <BuiltinRuleMenu check={rule.check} actions={props.actions} />
      </div>
      {props.open && (
        <div className="audits-rule-body">
          <GrowingRows listKey={rule.key} items={files} batch={GROUP_ROWS_BATCH}>
            {([file, findings]) => (
              <FileGroup
                key={file}
                file={file}
                findings={findings}
                nodes={trees?.get(file)}
                usage={report?.usage}
                actions={props.actions}
                panel={props.panel}
              />
            )}
          </GrowingRows>
        </div>
      )}
    </div>
  );
}

// A built-in rule's ⋯: turn its audit off, one click with Undo. It shows on hover and focus, so the count keeps the row's end.
function BuiltinRuleMenu(props: { readonly check: AuditCheckId; readonly actions: Actions }) {
  const translate = useTranslate();
  return (
    <span className="audits-rule-more-quiet" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      <MoreMenu
        className="audits-icon-button"
        title={translate('auditsUi.more')}
        width={220}
        items={[{ label: translate('auditsUi.off.menu'), onSelect: () => void props.actions.turnOff(props.check) }]}
      />
    </span>
  );
}

/** Findings by file, in the order the files first appear. */
export function byFile(findings: readonly AuditFinding[]): readonly (readonly [string, readonly AuditFinding[]])[] {
  const groups = new Map<string, AuditFinding[]>();
  for (const finding of findings) {
    const group = groups.get(finding.file);
    if (group === undefined) {
      groups.set(finding.file, [finding]);
    } else {
      group.push(finding);
    }
  }
  return [...groups];
}

/** Groups with at most this many occurrences start open; larger ones start closed. */
export const GROUP_OPEN_MAX = 5;
/** Files and occurrences an open group draws at a time; the rest follow as the list is scrolled. */
const GROUP_ROWS_BATCH = 100;

// A page, component or file under a rule: its icon, name and count behind a chevron, opening to
// its element rows, indented as the Navigator indents children. The row only opens and closes;
// going to an element is the element rows' job.
function FileGroup(props: {
  readonly file: string;
  readonly findings: readonly AuditFinding[];
  readonly nodes: readonly PageNode[] | undefined;
  readonly usage: ReadonlyMap<string, readonly string[]> | undefined;
  readonly actions: Actions;
  readonly panel: AuditsPanelProps;
}) {
  const translate = useTranslate();
  const [open, setOpen] = useState(props.findings.length <= GROUP_OPEN_MAX);
  const toggle = (): void => setOpen((value) => !value);
  const [first] = props.findings;
  const routes = routesUsing(props.file, props.findings, props.usage);
  const place = usePlaceLine(props.file, first?.fileKind, routes);
  const auditText = useAuditText();
  // Links that read the same (five "Get started" buttons) are told apart by number, in the order the file holds them.
  const links = props.findings.filter((finding) => finding.check === 'link-broken');
  const copies = copyNumbers(links, (finding) => `${occurrenceView(finding, props.nodes, auditText).label}\n${finding.detail}`);
  return (
    <div className={`audits-file-group ${open ? 'open' : ''}`}>
      <div className="list-item audits-row audits-group-row" role="button" tabIndex={0} aria-expanded={open} onClick={toggle} onKeyDown={activateOnKey(toggle)}>
        <span className="audits-chevron" aria-hidden="true">
          <ChevronRightIcon size={10} />
        </span>
        <FileKindIcon file={props.file} kind={first?.fileKind} />
        <span className="audits-occurrence-text">
          <span className="label audits-title" data-tooltip={props.file}>
            {first === undefined ? props.file : occurrenceName(first)}
          </span>
          {place !== undefined && (
            <span className="audits-place-line" data-tooltip={place.title}>
              {place.line}
            </span>
          )}
        </span>
        <span className="audits-count">{props.findings.length}</span>
        <span onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
          <MoreMenu
            className="audits-icon-button"
            title={translate('auditsUi.more')}
            width={200}
            items={[{ label: translate('auditsUi.silence.fileMenu'), onSelect: () => void props.actions.ignorePage(props.file, undefined) }]}
          />
        </span>
      </div>
      {open && (
        <div className="audits-file-body">
          <GrowingRows listKey={props.file} items={sameElementRuns(props.findings)} batch={GROUP_ROWS_BATCH}>
            {([only, ...others]) =>
              only === undefined ? undefined : others.length === 0 ? (
                <Occurrence
                  key={only.id}
                  finding={only}
                  nodes={props.nodes}
                  routes={routes}
                  copy={copies.get(only)}
                  actions={props.actions}
                  panel={props.panel}
                />
              ) : (
                <ElementGroup key={only.id} findings={[only, ...others]} nodes={props.nodes} routes={routes} actions={props.actions} panel={props.panel} />
              )
            }
          </GrowingRows>
        </div>
      )}
    </div>
  );
}

/**
 * Consecutive findings that are about one element, in the order they came: seven raw values in one `<style>`
 * are one element with seven findings, not seven rows that each read "style". A finding with no element of its own
 * stands alone.
 */
export function sameElementRuns(findings: readonly AuditFinding[]): readonly (readonly AuditFinding[])[] {
  const runs: AuditFinding[][] = [];
  for (const finding of findings) {
    const last = runs.at(-1);
    const lastElement = last?.[0]?.element;
    const sameElement = finding.element !== undefined && lastElement !== undefined && finding.element.path.join('.') === lastElement.path.join('.');
    if (last !== undefined && sameElement) {
      last.push(finding);
    } else {
      runs.push([finding]);
    }
  }
  assert(runs.reduce((count, run) => count + run.length, 0) === findings.length, 'Grouping keeps every finding');
  return runs;
}

/** One element that several findings are about: its own row (icon, name, count), the findings under it. */
function ElementGroup(props: {
  readonly findings: readonly AuditFinding[];
  readonly nodes: readonly PageNode[] | undefined;
  readonly routes: readonly string[];
  readonly actions: Actions;
  readonly panel: AuditsPanelProps;
}) {
  const [open, setOpen] = useState(props.findings.length <= GROUP_OPEN_MAX);
  const auditText = useAuditText();
  const [first] = props.findings;
  assert(first !== undefined, 'An element group has findings');
  const toggle = (): void => setOpen((value) => !value);
  const view = occurrenceView(first, props.nodes, auditText);
  const element = first.element;
  return (
    <div className={`audits-file-group audits-element-group ${open ? 'open' : ''}`}>
      <div
        className="list-item audits-row audits-group-row"
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={toggle}
        onKeyDown={activateOnKey(toggle)}
        onMouseEnter={element === undefined ? undefined : () => props.panel.onHover(first.file, element.path)}
        onMouseLeave={element === undefined ? undefined : () => props.panel.onHover(first.file, undefined)}
      >
        <span className="audits-chevron" aria-hidden="true">
          <ChevronRightIcon size={10} />
        </span>
        {view.icon}
        <span className="label audits-title" data-tooltip={view.label}>
          {view.label}
        </span>
        <span className="audits-count">{props.findings.length}</span>
      </div>
      {open && (
        <div className="audits-file-body">
          <GrowingRows listKey={first.id} items={props.findings} batch={GROUP_ROWS_BATCH}>
            {(finding) => (
              <Occurrence key={finding.id} finding={finding} nodes={props.nodes} routes={props.routes} actions={props.actions} panel={props.panel} />
            )}
          </GrowingRows>
        </div>
      )}
    </div>
  );
}

// A group heading's second line: what the place is and, for a component or layout, the pages it is on, so
// what a fix there changes is in view; the tooltip names every one.
function usePlaceLine(
  file: string,
  kind: AuditFinding['fileKind'] | undefined,
  routes: readonly string[],
): { readonly line: string; readonly title: string } | undefined {
  const translate = useTranslate();
  const what = placeKind(file, kind);
  if (what === 'file') {
    return undefined;
  }
  if (what === 'page') {
    const [route] = routes;
    const line = route === undefined ? translate('auditsUi.where.page') : translate('auditsUi.where.pageAt', { route });
    return { line, title: line };
  }
  const label = translate(what === 'layout' ? 'auditsUi.where.layout' : 'auditsUi.where.component');
  if (routes.length === 0) {
    return { line: label, title: label };
  }
  const { named, more } = namedRoutes(routes);
  const pages = more === 0 ? named : translate('auditsUi.where.more', { pages: named, count: more });
  return {
    line: translate('auditsUi.where.usedOn', { place: label, pages }),
    title: translate('auditsUi.where.title', { pages: routes.join(', ') }),
  };
}

/** The two scopes the panel offers: the whole site (the default) or the open page and what it uses. */
type PanelScope = Extract<AuditScope, 'site' | 'page'>;

const FILTER_LABELS: Readonly<Record<BuiltinAuditFilter, MessageKey>> = {
  all: 'auditsUi.filter.all',
  accessibility: 'auditsUi.filter.accessibility',
  seo: 'auditsUi.filter.seo',
  tokens: 'auditsUi.filter.tokens',
  performance: 'auditsUi.filter.performance',
};

function FilterIcon({ filter }: { readonly filter: AuditFilter }) {
  const Icon = filter === 'all' ? GaugeIcon : filter.startsWith('category:') ? StarIcon : CATEGORY_ICONS[builtinFilter(filter)];
  return <Icon size={14} />;
}

// A built-in category filter, `all` excluded: the caller has already sent `all` and the lint-only categories elsewhere.
function builtinFilter(filter: AuditFilter): Exclude<BuiltinAuditFilter, 'all'> {
  const found = AUDIT_FILTERS.find((candidate): candidate is Exclude<BuiltinAuditFilter, 'all'> => candidate === filter && candidate !== 'all');
  assert(found !== undefined, 'builtinFilter: a built-in category');
  return found;
}

const CATEGORY_ICONS = {
  accessibility: AccessibilityIcon,
  seo: TextIcon,
  tokens: DropletIcon,
  performance: GaugeIcon,
} as const;

const FILTER_KEY = 'stacki.audits.category';

/** The category this project's panel last showed. */
export function storedFilter(projectPath: string): AuditFilter {
  try {
    const raw = localStorage.getItem(`${FILTER_KEY}:${projectPath}`);
    return listedFilter(parseAuditFilter(raw ?? undefined));
  } catch {
    return 'all'; // Storage blocked: every category.
  }
}

// A stored filter the dropdown still lists, or every category: a category an earlier Stacki's custom audits named is gone.
function listedFilter(filter: AuditFilter | undefined): AuditFilter {
  if (filter === undefined) {
    return 'all';
  }
  const builtin = AUDIT_FILTERS.find((known) => known === filter);
  if (builtin !== undefined) {
    return builtin;
  }
  const lintOnly = LINT_ONLY_CATEGORIES.map((category) => LINT_ONLY_FILTERS[category]).find((known) => known === filter);
  return lintOnly ?? 'all';
}

function storeFilter(projectPath: string, filter: AuditFilter): void {
  try {
    localStorage.setItem(`${FILTER_KEY}:${projectPath}`, filter);
  } catch {
    // A choice that cannot be kept lasts this session only.
  }
}

/** A file's icon by what it is: a page, a component or layout, or any other file (a stylesheet, the config). */
export function FileKindIcon(props: { readonly file: string; readonly kind: AuditFinding['fileKind'] | undefined }) {
  const icon =
    props.kind === 'page' || props.file.startsWith('src/pages/') ? (
      <PagePanelIcon size={14} />
    ) : props.file.endsWith('.astro') ? (
      <ElementComponentIcon size={14} />
    ) : (
      <FileIcon size={14} />
    );
  return <span className="audits-occurrence-icon">{icon}</span>;
}

/** The page or component an occurrence is in, by name: `example-components`, `Card`. */
export function occurrenceName(finding: Pick<AuditFinding, 'file'>): string {
  const base = finding.file.split('/').pop() ?? finding.file;
  return base.replace(/\.(astro|mdx?|html)$/, '');
}

/** For a finding with no element of its own (a missing h1): the element its fix would change, so go-to shows it. */
export function fixTarget(finding: Pick<AuditFinding, 'file' | 'fix'>): readonly number[] | undefined {
  const fix = finding.fix;
  if (fix === undefined || fix.file !== finding.file) {
    return undefined;
  }
  const edit = fix.edits.find((candidate) => candidate.tag === 'attributes');
  return edit?.tag === 'attributes' ? edit.path : undefined;
}

/** What an occurrence row shows: the Navigator's icon and label for its element, or the file's for a finding about the whole file. */
export function occurrenceView(
  finding: AuditFinding,
  nodes: readonly PageNode[] | undefined,
  auditText: AuditText,
): { readonly icon: ReactNode; readonly label: string } {
  const element = finding.element;
  if (element === undefined) {
    return { icon: <FileKindIcon file={finding.file} kind={finding.fileKind} />, label: auditText.checkTitle(finding.check) };
  }
  const node = nodes === undefined ? undefined : nodeAt(nodes, element.path);
  const described = node === undefined ? { icon: elementIcon(element.tag, 14), label: element.tag } : describeNode(node, undefined);
  // A link reads by its words, `Button “Get started”`; any other instance found by its prop names the prop,
  // `Button · alt`: the field to edit in Settings.
  const words = finding.check === 'link-broken' && node !== undefined ? nodeWords(node) : undefined;
  const named = words === undefined ? described.label : `${described.label} “${words}”`;
  const label = finding.prop !== undefined && finding.check !== 'link-broken' && node?.kind === 'component' ? `${named} · ${finding.prop}` : named;
  return { icon: <span className="audits-occurrence-icon">{described.icon}</span>, label };
}

/**
 * The route "Create page" offers for a broken link: its path, when it is a site path no page has.
 * A fragment on a page that exists (`/about#team`), a relative link and an outside address offer none.
 */
export function missingRoute(finding: Pick<AuditFinding, 'check' | 'detail'>, routes: readonly string[]): string | undefined {
  const href = finding.check === 'link-broken' ? /href="([^"]*)"/.exec(finding.detail)?.[1] : undefined;
  const route = href?.split(/[?#]/)[0];
  if (route === undefined || !route.startsWith('/') || route.startsWith('//')) {
    return undefined;
  }
  const trim = (value: string): string => (value.length > 1 ? value.replace(/\/+$/, '') : value);
  return routes.some((known) => trim(known) === trim(route)) ? undefined : route;
}

/** The muted second line: the text in the finding's detail (`"Button Text"`, `href="/x"`), or that it is silenced and why, when a note says. */
export function occurrenceNote(
  finding: Pick<AuditFinding, 'detail' | 'excerpt'>,
  ignored: IgnoredFinding | undefined,
  translate: Translator = ENGLISH_TRANSLATE,
): string | undefined {
  if (ignored !== undefined) {
    return ignored.reason === undefined ? translate('auditsUi.silenced.chip') : translate('auditsUi.silence.note', { reason: ignored.reason });
  }
  if (finding.excerpt !== undefined) {
    return finding.excerpt;
  }
  const quoted = /"([^"]*)"/.exec(finding.detail)?.[1];
  return quoted === undefined || quoted.trim().length === 0 ? undefined : quoted;
}

function Occurrence(props: {
  readonly finding: AuditFinding;
  readonly nodes: readonly PageNode[] | undefined;
  readonly routes: readonly string[];
  /** Which one this is among rows that read the same. */
  readonly copy?: { readonly index: number; readonly count: number } | undefined;
  readonly actions: Actions;
  readonly panel: AuditsPanelProps;
}) {
  const translate = useTranslate();
  const { finding, actions, panel } = props;
  const [mode, setMode] = useState<'idle' | 'preview' | 'relink'>('idle');
  const element = finding.element;
  const ignoredBecause = actions.ignoredOf(finding);
  const fix = ignoredBecause === undefined ? finding.fix : undefined;
  const active = useContext(ActiveRowContext);
  const rowKey = finding.id;
  const selected = active.key === rowKey;
  const go = (): void => {
    active.pick(rowKey);
    panel.onReveal(finding.file, element?.path ?? fixTarget(finding), finding.prop, undefined, props.routes);
  };
  const href = /href="([^"]*)"/.exec(finding.detail)?.[1];
  const brokenRoute = missingRoute(finding, panel.routes);
  // Only a literal is rewritten: an href a component computes is fixed where its value is written.
  const relink =
    finding.check === 'link-broken' && element !== undefined && props.nodes !== undefined ? relinkTarget(props.nodes, element.path, finding.prop) : undefined;
  const auditText = useAuditText();
  const view = occurrenceView(finding, props.nodes, auditText);
  const link = ignoredBecause === undefined ? brokenLink(finding, brokenRoute) : undefined;
  const note =
    link === undefined
      ? occurrenceNote(finding, ignoredBecause, translate)
      : translate(link.missing === 'page' ? 'auditsUi.link.noPage' : 'auditsUi.link.noSection', { url: link.url });
  const noteTitle =
    link === undefined ? note : translate(link.missing === 'page' ? 'auditsUi.link.noPageTitle' : 'auditsUi.link.noSectionTitle', { url: link.url });
  const tag =
    finding.measure !== undefined
      ? auditText.measure(finding)
      : props.copy === undefined
        ? undefined
        : translate('auditsUi.copyOf', { index: props.copy.index, total: props.copy.count });
  return (
    <div className="audits-occurrence">
      <div
        className={`list-item audits-row audits-occurrence-row ${ignoredBecause === undefined ? '' : 'ignored'} ${selected ? 'selected' : ''}`}
        role="button"
        tabIndex={0}
        aria-current={selected ? 'true' : undefined}
        onClick={go}
        onKeyDown={activateOnKey(go)}
        onMouseEnter={element === undefined ? undefined : () => panel.onHover(finding.file, element.path)}
        onMouseLeave={element === undefined ? undefined : () => panel.onHover(finding.file, undefined)}
      >
        {view.icon}
        <span className="audits-occurrence-text">
          <span className="label audits-title" data-tooltip={view.label}>
            {view.label}
          </span>
          {note !== undefined && (
            <span className="audits-note-line" data-tooltip={noteTitle}>
              {note}
            </span>
          )}
        </span>
        {tag !== undefined && <span className="audits-tag">{tag}</span>}
        <span className="audits-hover-actions" onClick={(event) => event.stopPropagation()}>
          {fix !== undefined && (
            <button className="audits-link" data-tooltip={auditText.fixLabel(fix)} onClick={() => setMode(mode === 'preview' ? 'idle' : 'preview')}>
              {translate('auditsUi.fix')}
            </button>
          )}
          <button
            className="ghost audits-icon-button"
            aria-label={translate('auditsUi.fixWithAI')}
            data-tooltip={translate('auditsUi.fixWithAI')}
            onClick={() => void actions.handOff([finding])}
          >
            <SparkleIcon size={12} />
          </button>
          <MoreMenu
            className="audits-icon-button"
            title={translate('auditsUi.more')}
            width={180}
            items={[
              brokenRoute !== undefined && { label: translate('auditsUi.createPage', { route: brokenRoute }), onSelect: () => panel.onCreatePage(brokenRoute) },
              relink !== undefined && { label: translate('auditsUi.changeLink'), onSelect: () => setMode('relink') },
              ignoredBecause === undefined
                ? { label: translate('auditsUi.silence.menu'), onSelect: () => actions.silence(finding) }
                : { label: translate('auditsUi.silence.restore'), onSelect: () => void actions.restore(finding) },
            ]}
          />
        </span>
      </div>
      {mode === 'preview' && fix !== undefined && (
        <div className="audits-inset">
          <CodeBlock text={fix.before} language="astro" className="audits-code audits-before" label={translate('auditsUi.before')} />
          <CodeBlock text={fix.after} language="astro" className="audits-code" label={translate('auditsUi.after')} />
          <div className="audits-actions">
            <button className="audits-link" disabled={actions.busy} onClick={() => void actions.fix([finding], fix.label).then(() => setMode('idle'))}>
              {auditText.fixLabel(fix)}
            </button>
            <button className="audits-link muted" onClick={() => setMode('idle')}>
              {translate('ui.cancel')}
            </button>
          </div>
        </div>
      )}
      {mode === 'relink' && element !== undefined && relink !== undefined && (
        <div className="audits-inset">
          <Dropdown<string>
            ariaLabel={translate('auditsUi.linkTo')}
            placeholder={translate('auditsUi.pickPage')}
            value=""
            options={panel.routes.map((route) => ({ value: route, label: route }))}
            onChange={(route) => {
              setMode('idle');
              void actions.fix(
                [{ ...finding, fix: linkFix({ file: finding.file, path: element.path, href: href ?? '', at: relink }, route) }],
                translate('auditsUi.linkToLabel', { route }),
              );
            }}
          />
        </div>
      )}
    </div>
  );
}
