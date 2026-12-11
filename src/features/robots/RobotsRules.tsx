// The path rules, one quiet block per group of the file (owner request, 2026-12-03: no card per group, no card inside
// it; spacing and the controls' own fills set things apart). A group's head names its crawlers, with Add and Remove
// at its end. Each rule is one line, Block or Allow and its path, with the exact robots.txt line it writes
// (highlighted code; its plain words, "Starts with /blog", in the code's tip) and how many of the project's pages it
// matches (a tip lists them) under it. A rule that would hide every page from a search engine carries a warning
// mark with why in its tip. New rules are added in a dialog, with the action chosen first, never assumed: it starts
// at the useful one (Block where the group allows everything, Allow where it blocks everything), and a choice that
// would change nothing says so in a tip. Pages and folders are picked many at a time, or a pattern is typed in plain
// words (robotsPatterns.ts); either way it is one change, one review, one undo. Read only, each rule is plain words.
import { useScrolledSlice } from '../../ui/growingSlice';
import { useState } from 'react';
import { accessOf, groupsFor } from '../../../shared/properties/seo/robots/robotsAccess';
import { crawlerLabel, crawlersOf } from '../../../shared/properties/seo/robots/robotsCrawlers';
import type { RobotsGroup, RobotsOutline, RobotsRule } from '../../../shared/properties/seo/robots/robotsDocument';
import type { RobotsEdit } from '../../../shared/properties/seo/robots/robotsEdits';
import {
  defaultRuleKind,
  groupBase,
  pagesMatching,
  patternPath,
  RULE_PATTERNS,
  shapeOf,
  type PatternRefusal,
  type RulePattern,
} from '../../../shared/properties/seo/robots/robotsPatterns';
import { robotsPath } from '../../../shared/properties/seo/seoValues';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CodeInline } from '../../ui/CodeBlock';
import Dropdown, { type DropdownOption } from '../../ui/Dropdown';
import { reportErrorToast } from '../../ui/errorNotices';
import { CloseIcon, PlusIcon, TrashIcon, WarningTriangleIcon } from '../../ui/Icons';
import MultiSelect from '../../ui/MultiSelect';
import Popup from '../../ui/Popup';
import TipAnchor from '../../ui/TipAnchor';
import { SeoChip, SeoSection } from '../../ui/seo/SeoFrame';
import { ROBOTS_HELP } from './robotsHelp';
import type { PathChoice } from './robotsModel';
import { RulePathPicker } from './RulePathPicker';

type RuleKind = 'allow' | 'disallow';
/** How new rules are named: picked from the site's pages and folders, or one of the typed patterns. */
type AddMode = 'pick' | RulePattern;

export interface RobotsRulesProps {
  readonly outline: RobotsOutline;
  readonly paths: readonly PathChoice[];
  /** The project's own page paths, which each rule is matched against to say how many it reaches. */
  readonly pages: readonly string[];
  /** Rules are shown as words, not fields: a file code makes, or a person who may not change it. */
  readonly readOnly: boolean;
  readonly onEdit: (edit: RobotsEdit) => void;
}

/** Pages a rule's tip lists by name; the rest are counted. */
const MATCHES_SHOWN_MAX = 12;

const KIND_WORDS: Readonly<Record<RuleKind, MessageKey>> = { allow: 'seo.robots.rule.allow', disallow: 'seo.robots.rule.block' };
const DIRECTIVES: Readonly<Record<RuleKind, string>> = { allow: 'Allow', disallow: 'Disallow' };

const MODE_WORDS: Readonly<Record<AddMode, MessageKey>> = {
  pick: 'seo.robots.pattern.pick',
  folder: 'seo.robots.pattern.folder',
  starts: 'seo.robots.pattern.starts',
  ends: 'seo.robots.pattern.ends',
  contains: 'seo.robots.pattern.contains',
  exact: 'seo.robots.pattern.exact',
};

const MODE_PLACEHOLDERS: Readonly<Record<RulePattern, string>> = {
  folder: '/blog/',
  starts: '/drafts',
  ends: '.pdf',
  contains: 'preview',
  exact: '/thank-you',
};

const REFUSALS: Readonly<Record<PatternRefusal, MessageKey>> = {
  empty: 'seo.robots.pattern.refused.empty',
  marks: 'seo.robots.pattern.refused.marks',
  long: 'seo.robots.pattern.refused.long',
  space: 'seo.robots.pattern.refused.space',
};

function isRobotsPath(value: string): boolean {
  try {
    robotsPath(value);
    return true;
  } catch {
    return false;
  }
}

/** Block and Allow, each with what it does in a short muted line under it. */
function kindOptions(translate: ReturnType<typeof useTranslate>): DropdownOption<RuleKind>[] {
  return [
    { value: 'disallow', label: translate('seo.robots.rule.block'), description: translate('seo.robots.rule.blockHelp') },
    { value: 'allow', label: translate('seo.robots.rule.allow'), description: translate('seo.robots.rule.allowHelp') },
  ];
}

/** The line a rule writes, as robots.txt spells it: `Disallow: /blog/`. */
export function ruleLine(kind: RuleKind, path: string): string {
  return `${DIRECTIVES[kind]}: ${path}`;
}

/** A rule's plain words, its exact line as code, and how many pages it matches (a tip names them). */
function RuleMeta({ kind, path, pages }: { readonly kind: RuleKind; readonly path: string; readonly pages: readonly string[] }) {
  const translate = useTranslate();
  const shape = shapeOf(path);
  const words =
    shape.kind === 'site'
      ? translate('seo.robots.pattern.site')
      : shape.kind === 'pattern'
        ? `${translate(MODE_WORDS[shape.pattern])} ${shape.text}`
        : translate('seo.robots.pattern.custom');
  const matched = pagesMatching(path, pages, MATCHES_SHOWN_MAX);
  const more = matched.count - matched.shown.length;
  const tip =
    matched.count === 0
      ? translate('seo.robots.matches.noneHelp')
      : [...matched.shown, ...(more > 0 ? [translate('seo.robots.matches.more', { count: more })] : [])].join(', ');
  return (
    <div className="robots-rule-meta" data-robots-rule-meta>
      <TipAnchor text={words} className="robots-rule-code-tip">
        <CodeInline text={ruleLine(kind, path)} language="robots" className="robots-rule-code" />
      </TipAnchor>
      <TipAnchor text={tip} className="robots-matches-tip">
        <span className={matched.count === 0 ? 'robots-matches robots-matches-none' : 'robots-matches'} data-robots-matches={matched.count} tabIndex={0}>
          {matched.count === 0 ? translate('seo.robots.matches.none') : translate('seo.robots.matches', { count: matched.count })}
        </span>
      </TipAnchor>
    </div>
  );
}

/** The warning mark on a rule that hides every page from a search engine; why is its tip. */
function HidesSiteMark() {
  const translate = useTranslate();
  return (
    <TipAnchor text={translate('seo.robots.rule.hidesSite')} className="robots-warn-tip">
      <span className="robots-warn" data-robots-hides-site tabIndex={0} role="img" aria-label={translate('seo.robots.rule.hidesSite')}>
        <WarningTriangleIcon size={13} />
      </span>
    </TipAnchor>
  );
}

function RuleRow(props: {
  readonly rule: RobotsRule;
  readonly paths: readonly PathChoice[];
  readonly pages: readonly string[];
  readonly hidesSite: boolean;
  readonly readOnly: boolean;
  readonly onEdit: (edit: RobotsEdit) => void;
}) {
  const translate = useTranslate();
  const { rule } = props;
  if (props.readOnly) {
    return (
      <div className="robots-rule-block" data-robots-rule={rule.kind}>
        <div className="robots-rule robots-rule-read" data-robots-setting="rule-kind">
          <span className={rule.kind === 'disallow' ? 'robots-value robots-kind-value robots-value-blocked' : 'robots-value robots-kind-value'}>
            {translate(KIND_WORDS[rule.kind])}
          </span>
          <span className="robots-path" data-tooltip={rule.path}>
            {rule.path}
          </span>
          {props.hidesSite && <HidesSiteMark />}
        </div>
        <RuleMeta kind={rule.kind} path={rule.path} pages={props.pages} />
      </div>
    );
  }
  return (
    <div className="robots-rule-block" data-robots-rule={rule.kind}>
      <div className="robots-rule" data-robots-setting="rule-kind">
        {/* No tip on a control that already shows its value: what each choice does is said in its menu. */}
        <Dropdown<RuleKind>
          ariaLabel={translate('seo.robots.rule.kind')}
          className="robots-kind"
          menuWidthMin={240}
          optionLayout="stacked"
          value={rule.kind}
          disabled={!isRobotsPath(rule.path)}
          options={kindOptions(translate)}
          onChange={(kind) => props.onEdit({ op: 'set-rule', line: rule.line, kind, path: rule.path })}
        />
        <RulePathPicker
          path={rule.path}
          choices={props.paths}
          disabled={false}
          onCommit={(path) => props.onEdit({ op: 'set-rule', line: rule.line, kind: rule.kind, path })}
        />
        {props.hidesSite && <HidesSiteMark />}
        <button
          type="button"
          className="seo-icon-button"
          aria-label={translate('seo.remove', { name: rule.path || translate('seo.robots.rule.path') })}
          onClick={() => props.onEdit({ op: 'remove-rule', line: rule.line })}
        >
          <CloseIcon size={12} />
        </button>
      </div>
      <RuleMeta kind={rule.kind} path={rule.path} pages={props.pages} />
    </div>
  );
}

/**
 * New rules for one group: the action first (Allow or Block, starting at the useful one), then how they are named,
 * then the pages or the pattern, then Add. Nothing is written until Add, and Add writes exactly the lines shown.
 */
function AddRules(props: {
  readonly paths: readonly PathChoice[];
  readonly pages: readonly string[];
  readonly group: number;
  readonly names: string;
  readonly base: RuleKind;
  readonly onEdit: (edit: RobotsEdit) => void;
}) {
  const translate = useTranslate();
  const [chosenKind, setChosenKind] = useState<RuleKind | undefined>(undefined);
  const [mode, setMode] = useState<AddMode>('pick');
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [typed, setTyped] = useState('');
  const kind = chosenKind ?? defaultRuleKind(props.base);
  const redundant = kind === props.base;
  const built = mode === 'pick' ? undefined : patternPath(mode, typed);
  const paths: readonly string[] = mode === 'pick' ? picked : built?.ok === true ? [built.value] : [];
  const add = (): void => {
    if (mode !== 'pick' && built !== undefined && !built.ok) {
      reportErrorToast(translate(REFUSALS[built.error]));
      return;
    }
    if (paths.length === 0) {
      reportErrorToast(translate('seo.robots.pattern.refused.empty'));
      return;
    }
    props.onEdit({ op: 'add-rules', group: props.group, kind, paths });
    setPicked([]);
    setTyped('');
  };
  return (
    <div className="robots-add" data-robots-add={props.group}>
      <div className="robots-rule">
        {/* Only a choice that would change nothing carries a tip, a warning; the menu says what each choice does. */}
        <TipAnchor
          text={redundant ? translate(kind === 'allow' ? 'seo.robots.add.redundantAllow' : 'seo.robots.add.redundantBlock', { names: props.names }) : undefined}
          className="robots-add-kind-tip"
        >
          <Dropdown<RuleKind>
            ariaLabel={translate('seo.robots.rule.kind')}
            className={redundant ? 'robots-kind robots-kind-redundant' : 'robots-kind'}
            menuWidthMin={240}
            optionLayout="stacked"
            value={kind}
            options={kindOptions(translate)}
            onChange={setChosenKind}
          />
        </TipAnchor>
        <Dropdown<AddMode>
          ariaLabel={translate('seo.robots.pattern.label')}
          className="robots-add-mode"
          menuWidthMin={220}
          value={mode}
          options={(['pick', ...RULE_PATTERNS] as const).map((each) => ({ value: each, label: translate(MODE_WORDS[each]) }))}
          onChange={setMode}
        />
      </div>
      <div className="robots-rule robots-add-what">
        {mode === 'pick' ? (
          <MultiSelect<string>
            ariaLabel={translate('seo.robots.rule.add')}
            placeholder={translate('seo.robots.rule.search')}
            values={picked}
            selectAll
            options={props.paths.map((choice) => ({
              value: choice.path,
              label: choice.path,
              ...(choice.folder ? { hint: translate('seo.robots.rule.folder') } : {}),
            }))}
            onChange={setPicked}
          />
        ) : (
          <input
            className="seo-commit robots-pattern-input"
            aria-label={translate(MODE_WORDS[mode])}
            placeholder={MODE_PLACEHOLDERS[mode]}
            value={typed}
            spellCheck={false}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                add();
              }
            }}
          />
        )}
        <button type="button" className="robots-add-button" disabled={paths.length === 0} onClick={add}>
          {translate('seo.robots.add.button', { count: Math.max(paths.length, 1) })}
        </button>
      </div>
      {paths.length > 0 && (
        <div className="robots-add-preview" data-robots-add-preview>
          {paths.slice(0, 3).map((path) => (
            <RuleMeta key={path} kind={kind} path={path} pages={props.pages} />
          ))}
          {paths.length > 3 && <span className="seo-muted">{translate('seo.robots.matches.more', { count: paths.length - 3 })}</span>}
        </div>
      )}
    </div>
  );
}

/** The dialog new rules are added in: the add form, alone, for one group; Add writes and closes it. */
function AddRulesDialog(props: {
  readonly paths: readonly PathChoice[];
  readonly pages: readonly string[];
  readonly group: number;
  readonly names: string;
  readonly base: RuleKind;
  readonly onEdit: (edit: RobotsEdit) => void;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const title = translate('seo.robots.rule.addFor', { names: props.names });
  return (
    <Popup className="modal robots-add-dialog" role="dialog" label={title} onClose={props.onClose}>
      {({ close }) => (
        <>
          <div className="modal-header">{title}</div>
          <div className="modal-body robots-add-dialog-body">
            <AddRules
              paths={props.paths}
              pages={props.pages}
              group={props.group}
              names={props.names}
              base={props.base}
              onEdit={(edit) => {
                props.onEdit(edit);
                close();
              }}
            />
          </div>
          <div className="modal-footer">
            <button type="button" onClick={close}>
              {translate('seo.cancel')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}

/** Whether a Block rule for the whole site, in this group, is what a search engine follows: the site hides from it. */
function hidesSiteFromSearch(outline: RobotsOutline, group: RobotsGroup, rule: RobotsRule): boolean {
  if (rule.kind !== 'disallow') {
    return false;
  }
  if (rule.path !== '/') {
    return false;
  }
  return crawlersOf('search').some((crawler) => groupsFor(outline, crawler.agent).includes(group) && accessOf(outline, crawler.agent) === 'blocked');
}

const RULE_ROWS_BATCH = 100;

function GroupRules(
  props: Omit<RobotsRulesProps, 'outline'> & {
    readonly outline: RobotsOutline;
    readonly group: RobotsGroup;
    readonly index: number;
    readonly onAdd: () => void;
  },
) {
  const { shown, more, sentinelRef } = useScrolledSlice('rules', props.group.rules.length, RULE_ROWS_BATCH);
  const translate = useTranslate();
  const { group, index, readOnly, onEdit } = props;
  const names = groupNamesText(group, translate);
  const others = group.others.map((other) => `${other.field}: ${other.value}`).join('; ');
  return (
    <div className="robots-rule-group" data-robots-group={index}>
      <div className="robots-rule-head" data-robots-setting="rule-group">
        <span className="robots-rule-names">{names}</span>
        {!readOnly && (
          <>
            <TipAnchor text={translate('seo.robots.rule.addFor', { names })} className="robots-head-tip">
              <button
                type="button"
                className="seo-icon-button"
                data-robots-add-open={index}
                aria-label={translate('seo.robots.rule.addFor', { names })}
                onClick={props.onAdd}
              >
                <PlusIcon size={12} />
              </button>
            </TipAnchor>
            <TipAnchor text={translate('seo.robots.group.remove')} className="robots-head-tip">
              <button
                type="button"
                className="seo-icon-button"
                aria-label={translate('seo.robots.group.remove')}
                onClick={() => onEdit({ op: 'remove-group', group: index })}
              >
                <TrashIcon size={12} />
              </button>
            </TipAnchor>
          </>
        )}
      </div>
      {group.rules.slice(0, shown).map((rule) => (
        <RuleRow
          key={rule.line}
          rule={rule}
          paths={props.paths}
          pages={props.pages}
          hidesSite={hidesSiteFromSearch(props.outline, group, rule)}
          readOnly={readOnly}
          onEdit={onEdit}
        />
      ))}
      {more && <div ref={sentinelRef} aria-hidden="true" />}
      {others !== '' && (
        <div className="seo-chips">
          <SeoChip label={translate('seo.robots.group.others', { lines: others })} help={translate('seo.robots.group.othersHelp')} />
        </div>
      )}
    </div>
  );
}

function groupNamesText(group: RobotsGroup, translate: ReturnType<typeof useTranslate>): string {
  return group.agents.map((agent) => (agent.name === '*' ? translate('seo.robots.everyone') : crawlerLabel(agent.name))).join(', ');
}

export function RobotsRules({ outline, paths, pages, readOnly, onEdit }: RobotsRulesProps) {
  const translate = useTranslate();
  // The group whose add dialog is open: an index into the file's groups, or `new` for the first rules of a file
  // with none.
  const [adding, setAdding] = useState<number | 'new' | undefined>(undefined);
  const addingGroup = typeof adding === 'number' ? outline.groups[adding] : undefined;
  return (
    <SeoSection title={translate('seo.robots.rules')} help={translate(ROBOTS_HELP.rules.key)}>
      {outline.groups.map((group, index) => (
        <GroupRules
          key={group.agents[0]?.line ?? index}
          outline={outline}
          group={group}
          index={index}
          paths={paths}
          pages={pages}
          readOnly={readOnly}
          onEdit={onEdit}
          onAdd={() => setAdding(index)}
        />
      ))}
      {outline.groups.length === 0 && (
        <div className="robots-rule-empty">
          <span className="seo-empty-line">{translate('seo.robots.rules.empty')}</span>
          {!readOnly && (
            <button type="button" className="robots-text-button" data-robots-add-open="new" onClick={() => setAdding('new')}>
              <PlusIcon size={12} />
              {translate('seo.robots.rule.add')}
            </button>
          )}
        </div>
      )}
      {adding === 'new' && (
        <AddRulesDialog
          paths={paths}
          pages={pages}
          group={0}
          names={translate('seo.robots.everyone')}
          base="allow"
          onEdit={onEdit}
          onClose={() => setAdding(undefined)}
        />
      )}
      {addingGroup !== undefined && typeof adding === 'number' && (
        <AddRulesDialog
          paths={paths}
          pages={pages}
          group={adding}
          names={groupNamesText(addingGroup, translate)}
          base={groupBase(addingGroup.rules)}
          onEdit={onEdit}
          onClose={() => setAdding(undefined)}
        />
      )}
    </SeoSection>
  );
}
