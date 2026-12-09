// A rule of the project's own ESLint, Stylelint or Lighthouse CI in the Audits panel, drawn like Stacki's own rules: a
// single line with the icon its tool's words chose (tinted by priority), the tool's title, a small tag naming the tool,
// and the count. Opened, it shows the rule id, an (i) whose tip says what the rule checks (the tool's words, as Settings → Audits does) and a
// link to the tool's docs at the row's end (the docs stay visible: a tooltip is never their only home), then its
// findings by file (or, for Lighthouse, by page), each a plain message with its `file:line`.
//
// Clicking a finding goes there: in a page or component, the element whose source holds the line is selected (as the
// built-in rows do), and a place in a `<style>`, `<script>` or the frontmatter opens that code at the place; in any other
// file the code opens at the line; a Lighthouse page (its row or its heading) opens that page. Long lists draw
// in batches ("Show more") so a rule with thousands of findings stays quick: nothing is left out, only drawn later.
//
// A file the tool could not read at all (a parse error) is no rule anyone set: its row says so in plain words, "File
// couldn't be read", with why in the (i), no rule id and no Turn off; its files still open at the line.
import { Fragment, useState, type KeyboardEvent } from 'react';
import type { LintFinding } from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { ChevronRightIcon, ElementComponentIcon, ExternalIcon, FileIcon, PagePanelIcon } from '../../../ui/Icons';
import InfoHint from '../../../ui/InfoHint';
import MoreMenu from '../../../ui/MoreMenu';
import { LINT_AUDIT_ICON_COMPONENTS } from '../AuditIcons';
import { lintByPlace, type LintRuleGroup } from './lintView';
import { findingPlace, pagePath, toolName, UNREADABLE_FILE_RULES } from './lintText';

/** Rows drawn at first, and added by each "Show more": a batch, never a cap. */
export const LINT_ROWS_BATCH = 100;

export interface LintRowActions {
  /** Goes to the finding: selects its element, or opens its file at the line, or opens the measured page. */
  readonly go: (finding: LintFinding) => void;
  /** Opens the tool's docs for a rule. */
  readonly openDocs: (url: string) => void;
  /** Opens the Silence dialog for one finding: this spot, its file, or the rule everywhere (LintSilenceDialog.tsx). */
  readonly silence: (finding: LintFinding, title: string) => void;
  /** Turns the rule off in the project's config, after its dry run. */
  readonly turnOff: (rule: Pick<LintRuleGroup, 'tool' | 'ruleId' | 'title'>) => void;
  /** Opens Settings → Audits on the rule's tool. */
  readonly configure: () => void;
}

export function LintRuleRow(props: { readonly rule: LintRuleGroup; readonly open: boolean; readonly onToggle: () => void; readonly actions: LintRowActions }) {
  const translate = useTranslate();
  const { rule } = props;
  const Icon = LINT_AUDIT_ICON_COMPONENTS[rule.icon];
  const places = lintByPlace(rule.findings);
  const [shown, setShown] = useState(LINT_ROWS_BATCH);
  const unreadable = UNREADABLE_FILE_RULES.has(rule.ruleId);
  const title = unreadable ? translate('auditsUi.lint.parseError.title') : rule.title;
  const description = unreadable ? translate('auditsUi.lint.parseError.why', { tool: toolName(rule.tool) }) : rule.description;
  const docs = unreadable ? undefined : rule.docsUrl;
  return (
    <div className={`audits-rule lint-rule ${props.open ? 'open' : ''}`} data-lint-rule={`${rule.tool}:${rule.ruleId}`}>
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
        <span className="label audits-title" data-tooltip={unreadable ? title : `${title} (${rule.ruleId})`}>
          {title}
        </span>
        <span className="lint-source-tag" data-tooltip={translate('auditsUi.lint.fromTool', { tool: toolName(rule.tool) })}>
          {toolName(rule.tool)}
        </span>
        <span className="audits-count">{rule.findings.length}</span>
        {/* Shown on hover and keyboard focus, as a built-in rule's ⋯ is, so the count keeps the row's end. */}
        <span className="audits-rule-more-quiet" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
          <MoreMenu
            className="audits-icon-button"
            title={translate('auditsUi.more')}
            width={200}
            items={[
              docs !== undefined && { label: translate('auditsUi.lint.docs'), icon: <ExternalIcon size={12} />, onSelect: () => props.actions.openDocs(docs) },
              !unreadable && { label: translate('auditsUi.lint.turnOff'), onSelect: () => props.actions.turnOff(rule) },
              { label: translate('auditsUi.menu.configure'), onSelect: props.actions.configure },
            ]}
          />
        </span>
      </div>
      {props.open && (
        <div className="audits-rule-body">
          <div className="lint-rule-about">
            {unreadable ? <span>{title}</span> : <RuleId id={rule.ruleId} />}
            {/* Together, so a narrow panel moves both under the id rather than leaving Docs on a line alone. */}
            <span className="lint-rule-links">
              {description !== undefined && description !== title && <InfoHint text={description} />}
              {docs !== undefined && (
                <button type="button" className="audits-link lint-docs-link" onClick={() => props.actions.openDocs(docs)}>
                  {translate('auditsUi.lint.docs')}
                  <ExternalIcon size={11} />
                </button>
              )}
            </span>
          </div>
          {places.slice(0, shown).map(([place, findings]) => (
            <PlaceGroup key={place} place={place} findings={findings} title={unreadable ? undefined : title} actions={props.actions} />
          ))}
          {places.length > shown && <MoreButton rest={places.length - shown} onMore={() => setShown((count) => count + LINT_ROWS_BATCH)} />}
        </div>
      )}
    </div>
  );
}

/** A rule id that does not fit breaks after a slash first (`astro/jsx-a11y/` + `media-has-caption`). */
function RuleId(props: { readonly id: string }) {
  const parts = props.id.split('/');
  return (
    <span className="lint-rule-id">
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index < parts.length - 1 ? `${part}/` : part}
          <wbr />
        </Fragment>
      ))}
    </span>
  );
}

function MoreButton(props: { readonly rest: number; readonly onMore: () => void }) {
  const translate = useTranslate();
  return (
    <button type="button" className="audits-link lint-more" onClick={props.onMore}>
      {translate('auditsUi.lint.showMore', { count: Math.min(props.rest, LINT_ROWS_BATCH), rest: props.rest })}
    </button>
  );
}

/** Groups with at most this many findings start open, as the built-in ones do. */
const PLACE_OPEN_MAX = 5;

function PlaceGroup(props: {
  readonly place: string;
  readonly findings: readonly LintFinding[];
  /** The rule's title, for its Silence dialog; undefined for a file the tool could not read, which nothing silences. */
  readonly title: string | undefined;
  readonly actions: LintRowActions;
}) {
  const [open, setOpen] = useState(props.findings.length <= PLACE_OPEN_MAX);
  const [shown, setShown] = useState(LINT_ROWS_BATCH);
  const [first] = props.findings;
  const page = first?.file === undefined ? first?.page : undefined;
  // A measured page's heading also goes to that page, each time it is clicked, as a `<style>` block's heading goes to
  // its code: the page is the place, and its findings are about it as a whole.
  const toggle = (): void => {
    if (page !== undefined && first !== undefined) {
      props.actions.go(first);
    }
    setOpen((value) => !value);
  };
  const label = page !== undefined ? pagePath(page) : first?.file === undefined ? props.place : (first.file.split('/').pop() ?? first.file);
  return (
    <div className={`audits-file-group ${open ? 'open' : ''}`}>
      <div className="list-item audits-row audits-group-row" role="button" tabIndex={0} aria-expanded={open} onClick={toggle} onKeyDown={activateOnKey(toggle)}>
        <span className="audits-chevron" aria-hidden="true">
          <ChevronRightIcon size={10} />
        </span>
        <span className="audits-occurrence-icon">
          <PlaceIcon file={first?.file} />
        </span>
        <span className="label audits-title" data-tooltip={props.place}>
          {label}
        </span>
        <span className="audits-count">{props.findings.length}</span>
      </div>
      {open && (
        <div className="audits-file-body">
          {props.findings.slice(0, shown).map((finding, index) => (
            <Occurrence key={`${finding.line ?? 0}:${finding.column ?? 0}:${index}`} finding={finding} title={props.title} actions={props.actions} />
          ))}
          {props.findings.length > shown && <MoreButton rest={props.findings.length - shown} onMore={() => setShown((count) => count + LINT_ROWS_BATCH)} />}
        </div>
      )}
    </div>
  );
}

function Occurrence(props: { readonly finding: LintFinding; readonly title: string | undefined; readonly actions: LintRowActions }) {
  const translate = useTranslate();
  const { finding, title } = props;
  const place = findingPlace(finding);
  // The second line: where (`index.astro:12`), or for Lighthouse what was measured and on which element.
  const note = finding.file !== undefined ? shortPlace(finding) : (finding.measured ?? finding.selector);
  const go = (): void => props.actions.go(finding);
  return (
    <div className="audits-occurrence">
      <div
        className="list-item audits-row audits-occurrence-row lint-occurrence-row"
        role="button"
        tabIndex={0}
        aria-label={place === undefined ? finding.message : `${finding.message}, ${place}`}
        onClick={go}
        onKeyDown={activateOnKey(go)}
      >
        <span className={`lint-severity-dot ${finding.severity}`} aria-hidden="true" />
        <span className="audits-occurrence-text">
          {/* First, so it floats at the first line's end and the lines under it keep the row's whole width. */}
          {finding.fixable && (
            <span className="audits-tag lint-fixable" data-tooltip={translate('auditsUi.lint.fixableTitle', { tool: toolName(finding.tool) })}>
              {translate('auditsUi.lint.fixable')}
            </span>
          )}
          <span className="label audits-title" data-tooltip={finding.message}>
            {finding.message}
          </span>
          {note !== undefined && (
            <span className="audits-note-line" data-tooltip={place ?? note}>
              {note}
            </span>
          )}
        </span>
        {title !== undefined && (
          // Shown on hover and keyboard focus, as a built-in occurrence's actions are.
          <span className="audits-hover-actions" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
            <MoreMenu
              className="audits-icon-button"
              title={translate('auditsUi.more')}
              width={180}
              items={[{ label: translate('auditsUi.silence.menu'), onSelect: () => props.actions.silence(finding, title) }]}
            />
          </span>
        )}
      </div>
    </div>
  );
}

/** A place's icon, as the built-in rows draw it: a page, a component or layout, or any other file. */
function PlaceIcon(props: { readonly file: string | undefined }) {
  if (props.file === undefined) {
    return <FileIcon size={14} />;
  }
  if (props.file.startsWith('src/pages/')) {
    return <PagePanelIcon size={14} />;
  }
  return props.file.endsWith('.astro') ? <ElementComponentIcon size={14} /> : <FileIcon size={14} />;
}

/** `index.astro:12:5`: the file's name and the place in it; the whole path is in the tooltip. */
function shortPlace(finding: LintFinding): string | undefined {
  if (finding.file === undefined) {
    return undefined;
  }
  const name = finding.file.split('/').pop() ?? finding.file;
  if (finding.line === undefined) {
    return name;
  }
  return finding.column === undefined ? `${name}:${finding.line}` : `${name}:${finding.line}:${finding.column}`;
}

function activateOnKey(activate: () => void): (event: KeyboardEvent) => void {
  return (event) => {
    if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      activate();
    }
  };
}
