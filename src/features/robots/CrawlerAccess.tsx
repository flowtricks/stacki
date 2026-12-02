// "Who can visit": Everyone's rule, then each kind of crawler (a group) and each crawler in it, as inheritance
// (robotsInheritance.ts). A row that follows the rule above shows only the answer it gets, quietly, with a link mark;
// a row with its own rule shows its answer plainly on a soft fill, with a reset that returns it to the rule above.
// Each kind leads with its Central icon and each crawler with its brand mark; what a kind means is the tip on its
// name. A group's whole header opens and closes it; the menu on the right keeps its own click. Read only (a file code
// makes, or no permission to change it), every value is plain words and a group is opened only where a crawler in it
// differs.
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { crawlerLabel, crawlersOf, type CrawlerKind } from '../../../shared/properties/seo/robots/robotsCrawlers';
import type { RobotsOutline } from '../../../shared/properties/seo/robots/robotsDocument';
import type { AccessChoice } from '../../../shared/properties/seo/robots/robotsEdits';
import { crawlerName } from '../../../shared/properties/seo/seoValues';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import Dropdown, { type DropdownOption } from '../../ui/Dropdown';
import { ChevronRightIcon, LinkIcon, ResetIcon } from '../../ui/Icons';
import TipAnchor from '../../ui/TipAnchor';
import { SeoAddField } from '../../ui/seo/SeoAddField';
import { SeoSection } from '../../ui/seo/SeoFrame';
import { CrawlerLogo, KindIcon } from './RobotsIcons';
import {
  chooseCrawler,
  chooseGroup,
  everyoneRule,
  exceptionsOf,
  groupRules,
  loneRule,
  resetCrawler,
  resetGroup,
  type Effective,
  type RowAction,
  type RowRule,
} from './robotsInheritance';
import { otherCrawlers } from './robotsModel';

type Pick = 'inherit' | Effective | 'mixed';

const KINDS: readonly { readonly kind: CrawlerKind; readonly title: MessageKey; readonly help: MessageKey }[] = [
  { kind: 'search', title: 'seo.robots.search', help: 'seo.robots.searchHelp' },
  { kind: 'ai-training', title: 'seo.robots.aiTraining', help: 'seo.robots.aiTrainingHelp' },
  { kind: 'ai-search', title: 'seo.robots.aiSearch', help: 'seo.robots.aiSearchHelp' },
];

const WORDS: Readonly<Record<Effective | 'mixed', MessageKey>> = {
  allow: 'seo.robots.access.allow',
  block: 'seo.robots.access.block',
  partly: 'seo.robots.access.partly',
  mixed: 'seo.robots.access.mixed',
};

export interface CrawlerAccessProps {
  readonly outline: RobotsOutline;
  /** Values are shown as words, not menus: a file code makes, or a person who may not change it. */
  readonly readOnly: boolean;
  readonly onChoose: (agents: readonly string[], access: AccessChoice, name: string) => void;
}

/** The rule above a row: its name ("Everyone", "Search engines") and the answer it gives. */
interface Above {
  readonly name: string;
  readonly effective: Effective;
}

function pickOf(rule: RowRule): Pick {
  switch (rule.kind) {
    case 'inherit':
      return 'inherit';
    case 'own':
      return rule.choice;
    case 'mixed':
      return 'mixed';
    default: {
      const exhaustive: never = rule;
      return exhaustive;
    }
  }
}

function shownOf(rule: RowRule): Effective | 'mixed' {
  if (rule.kind === 'inherit') {
    return rule.effective;
  }
  return rule.kind === 'own' ? rule.choice : 'mixed';
}

/**
 * A row's answer. Inherited: the answer in quiet text after a link mark, its menu's first row "Same as <above>".
 * Its own: the answer in the text colour (Blocked tinted red) and a reset beside it. `above` is undefined for
 * Everyone, the root, which inherits from nothing and has no reset.
 */
function RuleCell(props: {
  readonly name: string;
  readonly rule: RowRule;
  readonly above: Above | undefined;
  readonly readOnly: boolean;
  readonly onSet: (access: 'allow' | 'block') => void;
  readonly onReset: () => void;
}) {
  const translate = useTranslate();
  const { rule, above } = props;
  const shown = shownOf(rule);
  const blocked = shown === 'block';
  const inheriting = rule.kind === 'inherit';
  const tip =
    above === undefined
      ? undefined
      : inheriting
        ? translate('seo.robots.inherit.tip', { name: above.name })
        : rule.kind === 'own'
          ? translate('seo.robots.own.tip', { name: above.name })
          : translate('seo.robots.mixed.tip');
  if (props.readOnly) {
    return (
      <TipAnchor text={tip} className="robots-cell">
        <span
          className={['robots-value', inheriting ? 'robots-value-inherit' : '', blocked ? 'robots-value-blocked' : ''].filter((name) => name !== '').join(' ')}
          data-robots-value={shown}
          data-robots-rule={rule.kind}
        >
          {inheriting && <LinkIcon size={11} />}
          {translate(WORDS[shown])}
        </span>
      </TipAnchor>
    );
  }
  const options: DropdownOption<Pick>[] = [];
  if (above !== undefined) {
    options.push({
      value: 'inherit',
      label: translate('seo.robots.inherit.option', { name: above.name }),
      triggerLabel: translate(WORDS[above.effective]),
      hint: translate(WORDS[above.effective]),
      icon: <LinkIcon size={11} />,
      dim: true,
    });
  }
  options.push({ value: 'allow', label: translate('seo.robots.access.allow') }, { value: 'block', label: translate('seo.robots.access.block') });
  // What the file says now, when no single choice says it: shown, and not one to pick.
  const pick = pickOf(rule);
  if (pick === 'partly' || pick === 'mixed') {
    options.push({ value: pick, label: translate(WORDS[pick]), disabled: true });
  }
  const classes = ['robots-access', inheriting ? 'robots-access-inherit' : 'robots-access-own', blocked ? 'robots-access-blocked' : ''];
  return (
    <span
      className="robots-cell"
      data-robots-rule={rule.kind}
      // The cell's clicks and keys are its own: a group header around it must not open or close for them.
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <TipAnchor text={tip} className="robots-cell-tip">
        <Dropdown<Pick>
          ariaLabel={translate('seo.robots.accessLabel', { name: props.name })}
          className={classes.filter((name) => name !== '').join(' ')}
          menuWidthMin={190}
          value={pick}
          options={options}
          onChange={(next) => {
            if (next === 'inherit') {
              props.onReset();
            } else if (next === 'allow' || next === 'block') {
              props.onSet(next);
            }
          }}
        />
      </TipAnchor>
      {above !== undefined && rule.kind !== 'inherit' && (
        <TipAnchor text={translate('seo.robots.reset', { name: above.name })} className="robots-reset-tip">
          <button
            type="button"
            className="seo-icon-button robots-reset"
            aria-label={translate('seo.robots.reset', { name: above.name })}
            onClick={props.onReset}
          >
            <ResetIcon size={12} />
          </button>
        </TipAnchor>
      )}
    </span>
  );
}

/** A row's name, which shrinks with an ellipsis so the value beside it never does; its tip says what it means. */
function RowName({
  text,
  help,
  strong,
  focusable,
}: {
  readonly text: string;
  readonly help: string | undefined;
  readonly strong?: boolean;
  readonly focusable: boolean;
}) {
  const name = (
    <span className="seo-row-text" tabIndex={help !== undefined && focusable ? 0 : undefined}>
      {text}
    </span>
  );
  return (
    <span className={strong === true ? 'seo-row-name robots-row-name robots-strong' : 'seo-row-name robots-row-name'}>
      {help === undefined ? (
        name
      ) : (
        <TipAnchor text={help} className="robots-name-tip">
          {name}
        </TipAnchor>
      )}
    </span>
  );
}

function rowClass(rule: RowRule, extra: string): string {
  return ['seo-row', 'robots-choice-row', extra, rule.kind === 'own' ? 'robots-override' : ''].filter((name) => name !== '').join(' ');
}

function CrawlerRow(props: {
  readonly agent: string;
  readonly rule: RowRule;
  readonly above: Above;
  readonly groupRule: RowRule | undefined;
  readonly readOnly: boolean;
  readonly onAction: (action: RowAction, name: string) => void;
}) {
  const label = crawlerLabel(props.agent);
  return (
    <div className={rowClass(props.rule, 'robots-single')} data-robots-crawler={props.agent}>
      <CrawlerLogo agent={props.agent} />
      <RowName text={label} help={label === props.agent ? undefined : props.agent} focusable />
      <RuleCell
        name={label}
        rule={props.rule}
        above={props.above}
        readOnly={props.readOnly}
        onSet={(access) => props.onAction(chooseCrawler(props.agent, access), label)}
        onReset={() => props.onAction(resetCrawler(props.agent, props.groupRule), label)}
      />
    </div>
  );
}

/** A group's header: the whole row opens and closes it (pointer, Enter or Space), the chevron only shows which. */
function GroupHeader(props: {
  readonly open: boolean;
  readonly expandable: boolean;
  readonly label: string;
  readonly rule: RowRule;
  readonly onToggle: () => void;
  readonly children: ReactNode;
}) {
  if (!props.expandable) {
    return <div className={rowClass(props.rule, '')}>{props.children}</div>;
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    // Only the header's own keys: a key inside the menu or a tip is that control's.
    if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      props.onToggle();
    }
  };
  return (
    <div
      className={rowClass(props.rule, 'robots-group-toggle')}
      role="button"
      tabIndex={0}
      aria-expanded={props.open}
      aria-label={props.label}
      data-robots-toggle
      onClick={props.onToggle}
      onKeyDown={onKeyDown}
    >
      <span className={props.open ? 'robots-chevron robots-chevron-open' : 'robots-chevron'} aria-hidden="true">
        <ChevronRightIcon size={12} />
      </span>
      {props.children}
    </div>
  );
}

function KindCard(props: CrawlerAccessProps & { readonly kind: CrawlerKind; readonly title: string; readonly help: string; readonly everyone: Above }) {
  const translate = useTranslate();
  const agents = crawlersOf(props.kind).map((crawler) => crawler.agent);
  const rules = groupRules(props.outline, agents);
  const exceptions = exceptionsOf(rules);
  // A group with an exception opens at first, so what differs is on screen; the person opens or closes it after.
  const [open, setOpen] = useState(exceptions.length > 0);
  const shown = props.readOnly ? exceptions.length > 0 : open;
  const onAction = (action: RowAction, name: string): void => props.onChoose(action.agents, action.access, name);
  const above: Above = rules.rule.kind === 'own' && rules.rule.choice !== 'partly' ? { name: props.title, effective: rules.rule.choice } : props.everyone;
  return (
    <div className="seo-card" data-robots-kind={props.kind}>
      <GroupHeader
        open={open}
        expandable={!props.readOnly}
        label={translate('seo.robots.expand', { name: props.title })}
        rule={rules.rule}
        onToggle={() => setOpen(!open)}
      >
        <KindIcon kind={props.kind} />
        <RowName text={props.title} help={props.help} strong focusable={props.readOnly} />
        <RuleCell
          name={props.title}
          rule={rules.rule}
          above={props.everyone}
          readOnly={props.readOnly}
          onSet={(access) => onAction(chooseGroup(agents, access), props.title)}
          onReset={() => onAction(resetGroup(agents), props.title)}
        />
      </GroupHeader>
      {shown &&
        rules.crawlers.map((crawler) => (
          <CrawlerRow
            key={crawler.agent}
            agent={crawler.agent}
            rule={crawler.rule}
            above={crawler.rule.kind === 'inherit' && crawler.rule.from === 'everyone' ? props.everyone : above}
            groupRule={rules.rule}
            readOnly={props.readOnly}
            onAction={onAction}
          />
        ))}
    </div>
  );
}

export function CrawlerAccess({ outline, readOnly, onChoose }: CrawlerAccessProps) {
  const translate = useTranslate();
  const everyoneName = translate('seo.robots.everyone');
  const everyone: Above = { name: everyoneName, effective: everyoneRule(outline) };
  const others = otherCrawlers(outline).filter((agent) => {
    try {
      return crawlerName(agent) === agent;
    } catch {
      // A name this editor could not write back stays editable as code only.
      return false;
    }
  });
  const onAction = (action: RowAction, name: string): void => onChoose(action.agents, action.access, name);
  return (
    <SeoSection title={translate('seo.robots.who')}>
      <div className="seo-card" data-robots-kind="everyone">
        <div className="seo-row robots-choice-row">
          <KindIcon kind="everyone" />
          <RowName text={everyoneName} help={translate('seo.robots.everyoneHelp')} strong focusable />
          <RuleCell
            name={everyoneName}
            rule={{ kind: 'own', choice: everyone.effective }}
            above={undefined}
            readOnly={readOnly}
            onSet={(access) => onChoose(['*'], access, everyoneName)}
            onReset={() => undefined}
          />
        </div>
      </div>
      {KINDS.map(({ kind, title, help }) => (
        <KindCard
          key={kind}
          kind={kind}
          title={translate(title)}
          help={translate(help)}
          everyone={everyone}
          outline={outline}
          readOnly={readOnly}
          onChoose={onChoose}
        />
      ))}
      {others.length > 0 && (
        <div className="seo-card">
          <div className="seo-muted">{translate('seo.robots.other')}</div>
          {others.map((agent) => (
            <CrawlerRow
              key={agent}
              agent={agent}
              rule={loneRule(outline, agent)}
              above={everyone}
              groupRule={undefined}
              readOnly={readOnly}
              onAction={onAction}
            />
          ))}
        </div>
      )}
      {!readOnly && (
        <SeoAddField
          label={translate('seo.robots.blockOther')}
          placeholder={translate('seo.robots.blockOther')}
          buttonLabel={translate('seo.robots.blockOther.button')}
          invalid={translate('seo.input.agent')}
          parse={crawlerName}
          onAdd={(agent) => onChoose([agent], 'block', agent)}
        />
      )}
    </SeoSection>
  );
}
