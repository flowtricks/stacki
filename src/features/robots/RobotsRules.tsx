// The path rules, one card per group of the file. Each rule is Allow or Block, its path, the plain words for that
// path ("Starts with /blog"), the exact robots.txt line it writes (highlighted code) and how many of the project's
// pages it matches (a tip lists them). New rules are added with the action chosen first, never assumed: it starts
// at the useful one (Block where the group allows everything, Allow where it blocks everything), and a choice that
// would change nothing says so in a tip. Pages and folders are picked many at a time, or a pattern is typed in plain
// words (robotsPatterns.ts); either way it is one change, one review, one undo. Read only, each rule is plain words.
import { useState } from 'react';
import { SEO_LIMITS } from '../../../shared/properties/seo/seoLimits';
import { crawlerLabel } from '../../../shared/properties/seo/robots/robotsCrawlers';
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
import Dropdown from '../../ui/Dropdown';
import { reportErrorToast } from '../../ui/errorNotices';
import { CloseIcon, TrashIcon } from '../../ui/Icons';
import MultiSelect from '../../ui/MultiSelect';
import TipAnchor from '../../ui/TipAnchor';
import { SeoCommitField } from '../../ui/seo/SeoAddField';
import { SeoChip, SeoSection } from '../../ui/seo/SeoFrame';
import type { PathChoice } from './robotsModel';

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

const PICKER_ROWS_MAX = 100;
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
      <span className="robots-rule-words">{words}</span>
      <CodeInline text={ruleLine(kind, path)} language="robots" className="robots-rule-code" />
      <TipAnchor text={tip} className="robots-matches-tip">
        <span className={matched.count === 0 ? 'robots-matches robots-matches-none' : 'robots-matches'} data-robots-matches={matched.count} tabIndex={0}>
          {matched.count === 0 ? translate('seo.robots.matches.none') : translate('seo.robots.matches', { count: matched.count })}
        </span>
      </TipAnchor>
    </div>
  );
}

function RuleRow(props: {
  readonly rule: RobotsRule;
  readonly pages: readonly string[];
  readonly readOnly: boolean;
  readonly onEdit: (edit: RobotsEdit) => void;
}) {
  const translate = useTranslate();
  const { rule } = props;
  if (props.readOnly) {
    return (
      <div className="robots-rule-block" data-robots-rule={rule.kind}>
        <div className="robots-rule robots-rule-read">
          <span className={rule.kind === 'disallow' ? 'robots-value robots-value-blocked' : 'robots-value'}>{translate(KIND_WORDS[rule.kind])}</span>
          <span className="robots-path" data-tooltip={rule.path}>
            {rule.path}
          </span>
        </div>
        <RuleMeta kind={rule.kind} path={rule.path} pages={props.pages} />
      </div>
    );
  }
  return (
    <div className="robots-rule-block" data-robots-rule={rule.kind}>
      <div className="robots-rule">
        <Dropdown<RuleKind>
          ariaLabel={translate('seo.robots.rule.kind')}
          className="robots-kind"
          menuWidthMin={110}
          value={rule.kind}
          disabled={!isRobotsPath(rule.path)}
          options={[
            { value: 'disallow', label: translate('seo.robots.rule.block') },
            { value: 'allow', label: translate('seo.robots.rule.allow') },
          ]}
          onChange={(kind) => props.onEdit({ op: 'set-rule', line: rule.line, kind, path: rule.path })}
        />
        <SeoCommitField
          label={translate('seo.robots.rule.path')}
          value={rule.path}
          invalid={translate('seo.input.path')}
          parse={robotsPath}
          onCommit={(path) => props.onEdit({ op: 'set-rule', line: rule.line, kind: rule.kind, path })}
        />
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
    props.onEdit({ op: 'add-rules', group: props.group, kind, paths: paths.slice(0, SEO_LIMITS.rulesPerEditMax) });
    setPicked([]);
    setTyped('');
  };
  return (
    <div className="robots-add" data-robots-add={props.group}>
      <div className="robots-rule">
        <TipAnchor
          text={
            redundant
              ? translate(kind === 'allow' ? 'seo.robots.add.redundantAllow' : 'seo.robots.add.redundantBlock', { names: props.names })
              : translate('seo.robots.add.kindHelp')
          }
          className="robots-add-kind-tip"
        >
          <Dropdown<RuleKind>
            ariaLabel={translate('seo.robots.rule.kind')}
            className={redundant ? 'robots-kind robots-kind-redundant' : 'robots-kind'}
            menuWidthMin={110}
            value={kind}
            options={[
              { value: 'disallow', label: translate('seo.robots.rule.block') },
              { value: 'allow', label: translate('seo.robots.rule.allow') },
            ]}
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
            valuesMax={SEO_LIMITS.rulesPerEditMax}
            options={props.paths.slice(0, PICKER_ROWS_MAX * 50).map((choice) => ({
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

function GroupCard(props: Omit<RobotsRulesProps, 'outline'> & { readonly group: RobotsGroup; readonly index: number }) {
  const translate = useTranslate();
  const { group, index, readOnly, onEdit } = props;
  const names = group.agents.map((agent) => (agent.name === '*' ? translate('seo.robots.everyone') : crawlerLabel(agent.name))).join(', ');
  const others = group.others.map((other) => `${other.field}: ${other.value}`).join('; ');
  return (
    <div className="seo-card" data-robots-group={index}>
      <div className="seo-row robots-group-head">
        <span className="seo-row-name" data-tooltip={names}>
          <span className="seo-row-text">{names}</span>
        </span>
        {!readOnly && (
          <button
            type="button"
            className="seo-icon-button"
            aria-label={translate('seo.robots.group.remove')}
            data-tooltip={translate('seo.robots.group.remove')}
            onClick={() => onEdit({ op: 'remove-group', group: index })}
          >
            <TrashIcon size={12} />
          </button>
        )}
      </div>
      {group.rules.map((rule) => (
        <RuleRow key={rule.line} rule={rule} pages={props.pages} readOnly={readOnly} onEdit={onEdit} />
      ))}
      {others !== '' && (
        <div className="seo-chips">
          <SeoChip label={translate('seo.robots.group.others', { lines: others })} help={translate('seo.robots.group.othersHelp')} />
        </div>
      )}
      {!readOnly && <AddRules paths={props.paths} pages={props.pages} group={index} names={names} base={groupBase(group.rules)} onEdit={onEdit} />}
    </div>
  );
}

export function RobotsRules({ outline, paths, pages, readOnly, onEdit }: RobotsRulesProps) {
  const translate = useTranslate();
  return (
    <SeoSection title={translate('seo.robots.rules')} help={translate('seo.robots.rulesHelp')}>
      {outline.groups.map((group, index) => (
        <GroupCard key={group.agents[0]?.line ?? index} group={group} index={index} paths={paths} pages={pages} readOnly={readOnly} onEdit={onEdit} />
      ))}
      {outline.groups.length === 0 && (
        <>
          <div className="seo-empty-line">{translate('seo.robots.rules.empty')}</div>
          {!readOnly && <AddRules paths={paths} pages={pages} group={0} names={translate('seo.robots.everyone')} base="allow" onEdit={onEdit} />}
        </>
      )}
    </SeoSection>
  );
}
