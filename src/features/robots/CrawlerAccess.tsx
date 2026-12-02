// "Who can visit": one choice for everyone, one for each kind of crawler, and each crawler on its own for
// those who open a kind up. Each kind leads with its Central icon and each crawler with its brand mark; what a
// kind means is the tip on its name. Read only (a file code makes, or no permission to change it), every value is
// plain words: no menus, no chevrons, and a kind's crawlers are listed only where they differ.
import { useState } from 'react';
import { crawlerLabel, crawlersOf, type CrawlerKind } from '../../../shared/properties/seo/robots/robotsCrawlers';
import type { RobotsOutline } from '../../../shared/properties/seo/robots/robotsDocument';
import type { AccessChoice } from '../../../shared/properties/seo/robots/robotsEdits';
import { crawlerName } from '../../../shared/properties/seo/seoValues';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import Dropdown, { type DropdownOption } from '../../ui/Dropdown';
import { ChevronDownIcon, ChevronRightIcon } from '../../ui/Icons';
import TipAnchor from '../../ui/TipAnchor';
import { SeoAddField } from '../../ui/seo/SeoAddField';
import { SeoSection } from '../../ui/seo/SeoFrame';
import { CrawlerLogo, KindIcon } from './RobotsIcons';
import { crawlerChoice, kindChoice, otherCrawlers, type CrawlerChoice } from './robotsModel';

type Shown = CrawlerChoice | 'mixed';

const KINDS: readonly { readonly kind: CrawlerKind; readonly title: MessageKey; readonly help: MessageKey }[] = [
  { kind: 'search', title: 'seo.robots.search', help: 'seo.robots.searchHelp' },
  { kind: 'ai-training', title: 'seo.robots.aiTraining', help: 'seo.robots.aiTrainingHelp' },
  { kind: 'ai-search', title: 'seo.robots.aiSearch', help: 'seo.robots.aiSearchHelp' },
];

const SHOWN_KEYS: Readonly<Record<Shown, MessageKey>> = {
  default: 'seo.robots.access.default',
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

function AccessChooser(props: {
  readonly name: string;
  readonly value: Shown;
  readonly everyone?: boolean;
  readonly readOnly: boolean;
  readonly onChoose: (access: AccessChoice) => void;
}) {
  const translate = useTranslate();
  if (props.readOnly) {
    return (
      <span className={props.value === 'block' ? 'robots-value robots-value-blocked' : 'robots-value'} data-robots-value={props.value}>
        {translate(SHOWN_KEYS[props.value])}
      </span>
    );
  }
  const options: DropdownOption<Shown>[] = [
    ...(props.everyone === true ? [] : [{ value: 'default' as const, label: translate('seo.robots.access.default') }]),
    { value: 'allow', label: translate('seo.robots.access.allow') },
    { value: 'block', label: translate('seo.robots.access.block') },
  ];
  // What the file says now, when no single choice says it: shown, and not one to pick.
  if (props.value === 'partly' || props.value === 'mixed') {
    options.push({ value: props.value, label: translate(SHOWN_KEYS[props.value]), disabled: true });
  }
  return (
    <Dropdown<Shown>
      ariaLabel={translate('seo.robots.accessLabel', { name: props.name })}
      className={props.value === 'block' ? 'robots-access robots-access-blocked' : 'robots-access'}
      menuWidthMin={170}
      value={props.value}
      options={options}
      onChange={(next) => {
        if (next === 'allow' || next === 'block' || next === 'default') {
          props.onChoose(next);
        }
      }}
    />
  );
}

/** A row's name, which shrinks with an ellipsis so the value beside it never does; its tip says what it means. */
function RowName({ text, help, strong }: { readonly text: string; readonly help: string | undefined; readonly strong?: boolean }) {
  const name = (
    <span className="seo-row-text" tabIndex={help === undefined ? undefined : 0}>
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

function CrawlerRow({ agent, outline, readOnly, onChoose }: CrawlerAccessProps & { readonly agent: string }) {
  const label = crawlerLabel(agent);
  return (
    <div className="seo-row robots-choice-row robots-single" data-robots-crawler={agent}>
      <CrawlerLogo agent={agent} />
      <RowName text={label} help={label === agent ? undefined : agent} />
      <AccessChooser name={label} value={crawlerChoice(outline, agent)} readOnly={readOnly} onChoose={(access) => onChoose([agent], access, label)} />
    </div>
  );
}

function KindCard(props: CrawlerAccessProps & { readonly kind: CrawlerKind; readonly title: string; readonly help: string }) {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  const agents = crawlersOf(props.kind).map((crawler) => crawler.agent);
  const value = kindChoice(props.outline, agents);
  // Read only, the crawlers are listed only when they do not all say the same.
  const shown = props.readOnly ? value === 'mixed' : open;
  return (
    <div className="seo-card" data-robots-kind={props.kind}>
      <div className="seo-row robots-choice-row">
        {!props.readOnly && (
          <button
            type="button"
            className="seo-icon-button robots-expand"
            aria-expanded={open}
            aria-label={translate('seo.robots.expand', { name: props.title })}
            onClick={() => setOpen(!open)}
          >
            {open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
          </button>
        )}
        <KindIcon kind={props.kind} />
        <RowName text={props.title} help={props.help} strong />
        <AccessChooser name={props.title} value={value} readOnly={props.readOnly} onChoose={(access) => props.onChoose(agents, access, props.title)} />
      </div>
      {shown && agents.map((agent) => <CrawlerRow key={agent} agent={agent} outline={props.outline} readOnly={props.readOnly} onChoose={props.onChoose} />)}
    </div>
  );
}

export function CrawlerAccess({ outline, readOnly, onChoose }: CrawlerAccessProps) {
  const translate = useTranslate();
  const everyone = translate('seo.robots.everyone');
  const others = otherCrawlers(outline).filter((agent) => {
    try {
      return crawlerName(agent) === agent;
    } catch {
      // A name this editor could not write back stays editable as code only.
      return false;
    }
  });
  return (
    <SeoSection title={translate('seo.robots.who')}>
      <div className="seo-card" data-robots-kind="everyone">
        <div className="seo-row robots-choice-row">
          <KindIcon kind="everyone" />
          <RowName text={everyone} help={translate('seo.robots.everyoneHelp')} strong />
          <AccessChooser
            everyone
            name={everyone}
            value={crawlerChoice(outline, '*')}
            readOnly={readOnly}
            onChoose={(access) => onChoose(['*'], access, everyone)}
          />
        </div>
      </div>
      {KINDS.map(({ kind, title, help }) => (
        <KindCard key={kind} kind={kind} title={translate(title)} help={translate(help)} outline={outline} readOnly={readOnly} onChoose={onChoose} />
      ))}
      {others.length > 0 && (
        <div className="seo-card">
          <div className="seo-muted">{translate('seo.robots.other')}</div>
          {others.map((agent) => (
            <CrawlerRow key={agent} agent={agent} outline={outline} readOnly={readOnly} onChoose={onChoose} />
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
