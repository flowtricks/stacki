// "Who can visit": Everyone's rule, then each kind of crawler (a group) and each crawler in it, as inheritance
// (robotsInheritance.ts), drawn as one calm list (owner request, 2026-12-03). Every row is the same component with the
// same layout and height: [chevron slot, kept even when empty] [icon or brand mark] [name, which ellipsizes, and its
// "?"] ... [one menu of one width, on one right edge]. Rows differ only by indent and weight: Everyone is the
// root, the kinds are indented one step and bold, their crawlers one more step and regular. Rows are set apart by
// spacing and a hover fill, never a card per row or a border, and the only filled box in a row is its own menu.
//
// A row that follows the rule above shows that answer inside its menu after a link mark, quiet, with "Follows <above>"
// in a tip; a row with its own answer shows it plainly on the menu's fill, and the menu's first option resets it to
// the rule above. The list is one keyboard tree: Up and Down move between rows, Right and Left open and close a group
// (or step into it and back out), Enter opens the row's menu, Space opens and closes a group. Read only (a file code
// makes, or no permission to change it), every value is plain words in the same place, and a group is opened only
// where a crawler in it differs.
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { crawlerLabel, crawlersOf, type CrawlerKind } from '../../../shared/properties/seo/robots/robotsCrawlers';
import type { RobotsOutline } from '../../../shared/properties/seo/robots/robotsDocument';
import type { AccessChoice } from '../../../shared/properties/seo/robots/robotsEdits';
import { assert } from '../../../shared/core/assert';
import { crawlerName } from '../../../shared/properties/seo/seoValues';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import Dropdown, { type DropdownOption } from '../../ui/Dropdown';
import HelpTip from '../../ui/HelpTip';
import { ChevronDownIcon, ChevronRightIcon, LinkIcon } from '../../ui/Icons';
import TipAnchor from '../../ui/TipAnchor';
import { SeoAddField } from '../../ui/seo/SeoAddField';
import { SeoSection } from '../../ui/seo/SeoFrame';
import { CrawlerLogo, KindIcon } from './RobotsIcons';
import { ROBOTS_HELP, type RobotsSetting } from './robotsHelp';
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
  type GroupRules,
  type RowAction,
  type RowRule,
} from './robotsInheritance';
import { otherCrawlers } from './robotsModel';
import { ROBOTS_PRESETS, presetAction, type RobotsPreset } from './robotsSummary';

type Pick = 'inherit' | Effective | 'mixed';
/** How deep a row sits: Everyone, a kind of crawler (or a crawler outside the lists), a crawler in a kind. */
type Level = 1 | 2 | 3;

const KINDS: readonly { readonly kind: CrawlerKind; readonly title: MessageKey; readonly help: MessageKey }[] = [
  { kind: 'search', title: 'seo.robots.search', help: ROBOTS_HELP.search.key },
  { kind: 'ai-training', title: 'seo.robots.aiTraining', help: ROBOTS_HELP['ai-training'].key },
  { kind: 'ai-search', title: 'seo.robots.aiSearch', help: ROBOTS_HELP['ai-search'].key },
];

const WORDS: Readonly<Record<Effective | 'mixed', MessageKey>> = {
  allow: 'seo.robots.access.allow',
  block: 'seo.robots.access.block',
  partly: 'seo.robots.access.partly',
  mixed: 'seo.robots.access.mixed',
};

const PRESET_WORDS: Readonly<Record<RobotsPreset, { readonly label: MessageKey; readonly help: MessageKey }>> = {
  open: { label: 'seo.robots.preset.open', help: 'seo.robots.preset.openHelp' },
  'block-training': { label: 'seo.robots.preset.blockTraining', help: 'seo.robots.preset.blockTrainingHelp' },
  private: { label: 'seo.robots.preset.private', help: 'seo.robots.preset.privateHelp' },
};

const EVERYONE_KEY = 'everyone';

/**
 * Sets the one width every row's menu shares, and the least width of the Presets menu: an invisible copy of a row
 * menu's face (its padding, link mark, widest answer and chevron), laid in the same grid cell as the real menu
 * (robots.css, .robots-menu-sizer). Each cell holds the same words, so every row's menu is the same width, and that
 * width is the widest answer in the language and font on screen. Why not a fixed width: 140px fitted "Partly blocked"
 * in the macOS font only; Linux's DejaVu Sans and longer languages ("Diblokir sebagian", "Blokada częściowa") were
 * cut short. The Presets menu grows past it only where its own word is longer ("Ajustes predefinidos"), so a long
 * placeholder never takes room from every crawler's name.
 */
function MenuWidthSizer() {
  const translate = useTranslate();
  const words = [...new Set(Object.values(WORDS).map((key) => translate(key)))];
  return (
    <span className="robots-menu-sizer" aria-hidden="true">
      <span className="robots-menu-sizer-mark">
        <LinkIcon size={11} />
      </span>
      <span className="robots-menu-sizer-words">
        {words.map((word) => (
          <span key={word}>{word}</span>
        ))}
      </span>
      <span className="robots-menu-sizer-chevron">
        <ChevronDownIcon size={11} />
      </span>
    </span>
  );
}

/** What the presets do, said inside the section heading's tip (ROBOTS_HELP.presets says why it has no "?" of its own). */
const PRESETS_HELP: MessageKey = 'seo.robots.presetsHelp';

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
 * A row's answer, in a menu of the one shared width (MenuWidthSizer). Inherited: the answer quiet after a link mark, "Follows <above>" in
 * its tip, its menu's first option "Same as <above>". Its own: the answer plainly on the menu's fill (Blocked tinted
 * red), its menu's first option "Reset to <above>". `above` is undefined for Everyone, the root, which inherits from
 * nothing and has no reset.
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
  let tip: string | undefined;
  if (above !== undefined) {
    if (inheriting) {
      tip = translate('seo.robots.inherit.tip', { name: above.name });
    } else if (rule.kind === 'own') {
      tip = translate('seo.robots.own.tip', { name: above.name });
    } else {
      tip = translate('seo.robots.mixed.tip');
    }
  }
  if (props.readOnly) {
    return (
      <span className="robots-cell" data-robots-rule={rule.kind}>
        <TipAnchor text={tip} className="robots-cell-tip">
          <span
            className={['robots-value', inheriting ? 'robots-value-inherit' : '', blocked ? 'robots-value-blocked' : '']
              .filter((name) => name !== '')
              .join(' ')}
            data-robots-value={shown}
            data-robots-rule={rule.kind}
          >
            {inheriting && (
              <span className="robots-link-mark" aria-hidden="true">
                <LinkIcon size={11} />
              </span>
            )}
            <span className="robots-value-text">{translate(WORDS[shown])}</span>
          </span>
        </TipAnchor>
        <MenuWidthSizer />
      </span>
    );
  }
  const options: DropdownOption<Pick>[] = [];
  if (above !== undefined) {
    options.push({
      value: 'inherit',
      label: translate(inheriting ? 'seo.robots.inherit.option' : 'seo.robots.reset', { name: above.name }),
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
      // The cell's clicks and keys are its own: the row around it must not open, close or move for them.
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <TipAnchor text={tip} className="robots-cell-tip">
        <Dropdown<Pick>
          ariaLabel={translate('seo.robots.accessLabel', { name: props.name })}
          className={classes.filter((name) => name !== '').join(' ')}
          menuWidthMin={200}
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
      <MenuWidthSizer />
    </span>
  );
}

/** What a row draws: the parts that differ between Everyone, a kind and a crawler. Everything else is the row's. */
interface RowSpec {
  readonly key: string;
  readonly level: Level;
  readonly icon: ReactNode;
  readonly label: string;
  /** A "?" right of the name, for a concept that needs one; a crawler's own name carries its tip instead. */
  readonly help: string | undefined;
  readonly nameTip: string | undefined;
  readonly setting: RobotsSetting;
  /** Open or closed, for a kind of crawler with crawlers to show; undefined for a row with nothing under it. */
  readonly disclosure: { readonly open: boolean; readonly kind: CrawlerKind } | undefined;
  readonly cell: ReactNode;
  readonly data: Readonly<Record<string, string>>;
}

/**
 * One row of the tree. The whole row is the keyboard stop (one per tree, roving) and, for a group, the click that
 * opens and closes it; the chevron only shows which. The chevron slot is kept on every row so icons line up.
 */
function VisitorRow(props: {
  readonly spec: RowSpec;
  readonly active: boolean;
  readonly onFocusRow: (key: string) => void;
  readonly onToggle: (kind: CrawlerKind) => void;
}) {
  const { spec } = props;
  const disclosure = spec.disclosure;
  // A name ellipsizes when the panel is narrow and the language long ("Поисковики" beside "Частичный запрет" at 322px),
  // so its whole words are always in a tip: a crawler's own tip names it, Everyone's and a kind's is the name itself.
  const name = (
    <span className="robots-name-text" data-tooltip={spec.nameTip === undefined ? spec.label : undefined}>
      {spec.label}
    </span>
  );
  return (
    <div
      className="robots-row"
      role="treeitem"
      aria-level={spec.level}
      aria-expanded={disclosure === undefined ? undefined : disclosure.open}
      aria-selected={false}
      tabIndex={props.active ? 0 : -1}
      data-robots-row={spec.key}
      data-robots-level={spec.level}
      data-robots-setting={spec.setting}
      {...(disclosure === undefined ? {} : { 'data-robots-toggle': disclosure.kind })}
      {...Object.fromEntries(Object.entries(spec.data).map(([name, value]) => [`data-robots-${name}`, value]))}
      onFocus={(event) => {
        if (event.target === event.currentTarget) {
          props.onFocusRow(spec.key);
        }
      }}
      onClick={() => {
        if (disclosure !== undefined) {
          props.onToggle(disclosure.kind);
        }
      }}
    >
      <span className={disclosure?.open === true ? 'robots-chevron robots-chevron-open' : 'robots-chevron'} aria-hidden="true">
        {disclosure !== undefined && <ChevronRightIcon size={12} />}
      </span>
      {spec.icon}
      {/* Everyone and the kinds are bold; a crawler, at any level, is regular. */}
      <span className={spec.setting === 'crawler' ? 'robots-name' : 'robots-name robots-strong'}>
        {spec.nameTip === undefined ? (
          name
        ) : (
          <TipAnchor text={spec.nameTip} className="robots-name-tip">
            {name}
          </TipAnchor>
        )}
        {spec.help !== undefined && (
          // The "?" keeps its own pointer: hovering or clicking it never opens or closes the group.
          <span className="robots-help" onClick={(event) => event.stopPropagation()}>
            <HelpTip text={spec.help} />
          </span>
        )}
      </span>
      {spec.cell}
    </div>
  );
}

/** Every row the tree draws, in order: Everyone, each kind and (when open) its crawlers, then the file's others. */
function treeRows(input: {
  readonly outline: RobotsOutline;
  readonly readOnly: boolean;
  readonly open: ReadonlySet<CrawlerKind>;
  readonly everyone: Above;
  readonly kinds: readonly { readonly kind: CrawlerKind; readonly title: string; readonly help: string; readonly rules: GroupRules }[];
  readonly others: readonly string[];
  readonly translate: ReturnType<typeof useTranslate>;
  readonly onAction: (action: RowAction, name: string) => void;
  readonly onChoose: CrawlerAccessProps['onChoose'];
}): readonly RowSpec[] {
  const { translate, everyone, readOnly, onAction } = input;
  const rows: RowSpec[] = [
    {
      key: EVERYONE_KEY,
      level: 1,
      icon: <KindIcon kind="everyone" />,
      label: everyone.name,
      help: translate(ROBOTS_HELP.everyone.key),
      nameTip: undefined,
      setting: 'everyone',
      disclosure: undefined,
      data: { kind: 'everyone' },
      cell: (
        <RuleCell
          name={everyone.name}
          rule={{ kind: 'own', choice: everyone.effective }}
          above={undefined}
          readOnly={readOnly}
          onSet={(access) => input.onChoose(['*'], access, everyone.name)}
          onReset={() => undefined}
        />
      ),
    },
  ];
  for (const { kind, title, help, rules } of input.kinds) {
    const agents = rules.crawlers.map((crawler) => crawler.agent);
    const open = readOnly ? exceptionsOf(rules).length > 0 : input.open.has(kind);
    rows.push({
      key: kind,
      level: 2,
      icon: <KindIcon kind={kind} />,
      label: title,
      help,
      nameTip: undefined,
      setting: kind,
      disclosure: readOnly ? undefined : { open, kind },
      data: { kind },
      cell: (
        <RuleCell
          name={title}
          rule={rules.rule}
          above={everyone}
          readOnly={readOnly}
          onSet={(access) => onAction(chooseGroup(agents, access), title)}
          onReset={() => onAction(resetGroup(agents), title)}
        />
      ),
    });
    if (!open) {
      continue;
    }
    const groupAbove: Above = rules.rule.kind === 'own' && rules.rule.choice !== 'partly' ? { name: title, effective: rules.rule.choice } : everyone;
    for (const crawler of rules.crawlers) {
      const above = crawler.rule.kind === 'inherit' && crawler.rule.from === 'everyone' ? everyone : groupAbove;
      rows.push(crawlerRow({ agent: crawler.agent, rule: crawler.rule, above, groupRule: rules.rule, level: 3, readOnly, translate, onAction }));
    }
  }
  for (const agent of input.others) {
    rows.push(crawlerRow({ agent, rule: loneRule(input.outline, agent), above: everyone, groupRule: undefined, level: 2, readOnly, translate, onAction }));
  }
  assert(rows.length >= 1 + input.kinds.length, 'treeRows: Everyone and every kind are drawn');
  assert(rows[0]?.key === EVERYONE_KEY, 'treeRows: Everyone leads');
  return rows;
}

function crawlerRow(input: {
  readonly agent: string;
  readonly rule: RowRule;
  readonly above: Above;
  readonly groupRule: RowRule | undefined;
  readonly level: Level;
  readonly readOnly: boolean;
  readonly translate: ReturnType<typeof useTranslate>;
  readonly onAction: (action: RowAction, name: string) => void;
}): RowSpec {
  const label = crawlerLabel(input.agent);
  return {
    key: `crawler:${input.agent}`,
    level: input.level,
    icon: <CrawlerLogo agent={input.agent} />,
    label,
    help: undefined,
    nameTip: input.translate(ROBOTS_HELP.crawler.key, { agent: input.agent }),
    setting: 'crawler',
    disclosure: undefined,
    data: { crawler: input.agent },
    cell: (
      <RuleCell
        name={label}
        rule={input.rule}
        above={input.above}
        readOnly={input.readOnly}
        onSet={(access) => input.onAction(chooseCrawler(input.agent, access), label)}
        onReset={() => input.onAction(resetCrawler(input.agent, input.groupRule), label)}
      />
    ),
  };
}

/** The tree's own keys: where focus goes for each, or which group opens or closes. Pure over the rows on screen. */
type TreeMove = { readonly kind: 'focus'; readonly index: number } | { readonly kind: 'toggle'; readonly group: CrawlerKind } | { readonly kind: 'menu' };

function treeMove(rows: readonly HTMLElement[], index: number, key: string, direction: 'ltr' | 'rtl'): TreeMove | undefined {
  assert(index >= 0, 'treeMove: the key is on a row');
  assert(index < rows.length, 'treeMove: the row is in the tree');
  const row = rows[index];
  assert(row !== undefined, 'treeMove: the row exists');
  const group = row.dataset['robotsToggle'];
  const expanded = row.getAttribute('aria-expanded') === 'true';
  const inward = direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
  const outward = direction === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
  switch (key) {
    case 'ArrowDown':
      return index + 1 < rows.length ? { kind: 'focus', index: index + 1 } : undefined;
    case 'ArrowUp':
      return index > 0 ? { kind: 'focus', index: index - 1 } : undefined;
    case 'Home':
      return { kind: 'focus', index: 0 };
    case 'End':
      return { kind: 'focus', index: rows.length - 1 };
    case 'Enter':
      return { kind: 'menu' };
    case ' ':
      return isKind(group) ? { kind: 'toggle', group } : undefined;
    default:
      break;
  }
  if (key === inward) {
    if (isKind(group)) {
      return expanded ? { kind: 'focus', index: Math.min(index + 1, rows.length - 1) } : { kind: 'toggle', group };
    }
    return undefined;
  }
  if (key === outward) {
    if (isKind(group) && expanded) {
      return { kind: 'toggle', group };
    }
    const level = Number(row.getAttribute('aria-level'));
    for (let back = index - 1; back >= 0; back -= 1) {
      if (Number(rows[back]?.getAttribute('aria-level')) < level) {
        return { kind: 'focus', index: back };
      }
    }
  }
  return undefined;
}

function isKind(value: string | undefined): value is CrawlerKind {
  return value === 'search' || value === 'ai-training' || value === 'ai-search';
}

/**
 * The presets: one menu in the section's head that sets many crawlers at once; the editor confirms what needs it.
 * It carries no "?" of its own: the heading's one tip explains it, so the head never shows two "?" side by side.
 */
function Presets({ outline, onChoose }: { readonly outline: RobotsOutline; readonly onChoose: CrawlerAccessProps['onChoose'] }) {
  const translate = useTranslate();
  return (
    <span className="robots-presets" data-robots-setting="presets">
      <Dropdown<RobotsPreset | 'none'>
        ariaLabel={translate('seo.robots.presets')}
        className="robots-presets-menu"
        menuClassName="robots-presets-popup"
        // As wide as the panel allows (Dropdown caps a described menu at 280px), so a description stays within two lines.
        menuWidthMin={280}
        optionLayout="stacked"
        placeholder={translate('seo.robots.presets')}
        value="none"
        options={ROBOTS_PRESETS.map((preset) => ({
          value: preset,
          label: translate(PRESET_WORDS[preset].label),
          description: translate(PRESET_WORDS[preset].help),
        }))}
        onChange={(preset) => {
          if (preset !== 'none') {
            const action = presetAction(preset, outline);
            onChoose(action.agents, action.access, translate(PRESET_WORDS[preset].label));
          }
        }}
      />
      <MenuWidthSizer />
    </span>
  );
}

export function CrawlerAccess({ outline, readOnly, onChoose }: CrawlerAccessProps) {
  const translate = useTranslate();
  const everyoneName = translate('seo.robots.everyone');
  const everyone: Above = { name: everyoneName, effective: everyoneRule(outline) };
  const kinds = KINDS.map(({ kind, title, help }) => ({
    kind,
    title: translate(title),
    help: translate(help),
    rules: groupRules(
      outline,
      crawlersOf(kind).map((crawler) => crawler.agent),
    ),
  }));
  // A group with an exception opens at first, so what differs is on screen; the person opens or closes it after.
  const [open, setOpen] = useState<ReadonlySet<CrawlerKind>>(
    () => new Set(kinds.filter((each) => exceptionsOf(each.rules).length > 0).map((each) => each.kind)),
  );
  const [activeKey, setActiveKey] = useState(EVERYONE_KEY);
  const tree = useRef<HTMLDivElement>(null);
  const others = otherCrawlers(outline).filter((agent) => {
    try {
      return crawlerName(agent) === agent;
    } catch {
      // A name this editor could not write back stays editable as code only.
      return false;
    }
  });
  const onAction = (action: RowAction, name: string): void => onChoose(action.agents, action.access, name);
  // From the state React holds, not this render's copy: two groups toggled before a render must both change.
  const toggle = (kind: CrawlerKind): void =>
    setOpen((previous) => {
      const next = new Set(previous);
      if (next.has(kind)) {
        next.delete(kind);
      } else {
        next.add(kind);
      }
      return next;
    });
  const rows = treeRows({ outline, readOnly, open, everyone, kinds, others, translate, onAction, onChoose });
  // The roving stop falls back to Everyone when the row that had it is closed away, so Tab always reaches the tree.
  const active = rows.some((row) => row.key === activeKey) ? activeKey : EVERYONE_KEY;
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || target.getAttribute('role') !== 'treeitem' || tree.current === null) {
      return;
    }
    const drawn = [...tree.current.querySelectorAll<HTMLElement>('[role="treeitem"]')];
    const move = treeMove(drawn, drawn.indexOf(target), event.key, getComputedStyle(target).direction === 'rtl' ? 'rtl' : 'ltr');
    if (move === undefined) {
      return;
    }
    event.preventDefault();
    switch (move.kind) {
      case 'focus':
        drawn[move.index]?.focus();
        break;
      case 'toggle':
        toggle(move.group);
        break;
      case 'menu':
        target.querySelector<HTMLButtonElement>('.dd-trigger')?.click();
        break;
      default: {
        const exhaustive: never = move;
        return exhaustive;
      }
    }
  };
  return (
    <SeoSection
      title={translate('seo.robots.who')}
      // One "?" for the whole head: what a crawler is, then (where the presets show) what they do.
      help={readOnly ? translate(ROBOTS_HELP.who.key) : `${translate(ROBOTS_HELP.who.key)} ${translate(PRESETS_HELP)}`}
      action={readOnly ? undefined : <Presets outline={outline} onChoose={onChoose} />}
    >
      <div ref={tree} className="robots-visitors" role="tree" aria-label={translate('seo.robots.who')} onKeyDown={onKeyDown}>
        {rows.map((spec, index) => (
          <VisitorRowWithCaption
            key={spec.key}
            spec={spec}
            first={others.length > 0 && index === rows.length - others.length}
            active={spec.key === active}
            onFocusRow={setActiveKey}
            onToggle={toggle}
          />
        ))}
      </div>
      {!readOnly && (
        <div className="robots-add-other" data-robots-setting="block-other">
          <SeoAddField
            label={translate('seo.robots.blockOther')}
            placeholder={translate('seo.robots.blockOther')}
            buttonLabel={translate('seo.robots.blockOther.button')}
            invalid={translate('seo.input.agent')}
            parse={crawlerName}
            onAdd={(agent) => onChoose([agent], 'block', agent)}
          />
          <HelpTip text={translate(ROBOTS_HELP['block-other'].key)} />
        </div>
      )}
    </SeoSection>
  );
}

/** A row, after the quiet "Other crawlers" caption when it is the first crawler outside the lists. */
function VisitorRowWithCaption(props: {
  readonly spec: RowSpec;
  readonly first: boolean;
  readonly active: boolean;
  readonly onFocusRow: (key: string) => void;
  readonly onToggle: (kind: CrawlerKind) => void;
}) {
  const translate = useTranslate();
  return (
    <>
      {props.first && (
        <div className="robots-caption" role="presentation" data-robots-setting="other">
          <span className="robots-caption-text">{translate('seo.robots.other')}</span>
          <HelpTip text={translate(ROBOTS_HELP.other.key)} />
        </div>
      )}
      <VisitorRow spec={props.spec} active={props.active} onFocusRow={props.onFocusRow} onToggle={props.onToggle} />
    </>
  );
}
