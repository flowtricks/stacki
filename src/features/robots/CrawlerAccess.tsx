// "Who can visit": one choice for everyone, one for each kind of crawler, and each crawler on its own for
// those who open a kind up.
import { useState } from 'react';
import { crawlerLabel, crawlersOf, type CrawlerKind } from '../../../shared/properties/seo/robots/robotsCrawlers';
import type { RobotsOutline } from '../../../shared/properties/seo/robots/robotsDocument';
import type { AccessChoice } from '../../../shared/properties/seo/robots/robotsEdits';
import { crawlerName } from '../../../shared/properties/seo/seoValues';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import Dropdown, { type DropdownOption } from '../../ui/Dropdown';
import { ChevronDownIcon, ChevronRightIcon } from '../../ui/Icons';
import InfoHint from '../../ui/InfoHint';
import { SeoAddField } from '../../ui/seo/SeoAddField';
import { SeoSection } from '../../ui/seo/SeoFrame';
import { crawlerChoice, kindChoice, otherCrawlers, type CrawlerChoice } from './robotsModel';

type Shown = CrawlerChoice | 'mixed';

const KINDS: readonly { readonly kind: CrawlerKind; readonly title: MessageKey; readonly help: MessageKey }[] = [
  { kind: 'search', title: 'seo.robots.search', help: 'seo.robots.searchHelp' },
  { kind: 'ai-training', title: 'seo.robots.aiTraining', help: 'seo.robots.aiTrainingHelp' },
  { kind: 'ai-search', title: 'seo.robots.aiSearch', help: 'seo.robots.aiSearchHelp' },
];

export interface CrawlerAccessProps {
  readonly outline: RobotsOutline;
  readonly disabled: boolean;
  readonly onChoose: (agents: readonly string[], access: AccessChoice, name: string) => void;
}

function AccessChooser(props: {
  readonly name: string;
  readonly value: Shown;
  readonly everyone?: boolean;
  readonly disabled: boolean;
  readonly onChoose: (access: AccessChoice) => void;
}) {
  const translate = useTranslate();
  const options: DropdownOption<Shown>[] = [
    ...(props.everyone === true ? [] : [{ value: 'default' as const, label: translate('seo.robots.access.default') }]),
    { value: 'allow', label: translate('seo.robots.access.allow') },
    { value: 'block', label: translate('seo.robots.access.block') },
  ];
  // What the file says now, when no single choice says it: shown, and not one to pick.
  if (props.value === 'partly' || props.value === 'mixed') {
    options.push({ value: props.value, label: translate(props.value === 'partly' ? 'seo.robots.access.partly' : 'seo.robots.access.mixed'), disabled: true });
  }
  return (
    <Dropdown<Shown>
      ariaLabel={translate('seo.robots.accessLabel', { name: props.name })}
      className={props.value === 'block' ? 'robots-access robots-access-blocked' : 'robots-access'}
      menuWidthMin={170}
      value={props.value}
      options={options}
      disabled={props.disabled}
      onChange={(next) => {
        if (next === 'allow' || next === 'block' || next === 'default') {
          props.onChoose(next);
        }
      }}
    />
  );
}

function CrawlerRow({ agent, outline, disabled, onChoose }: CrawlerAccessProps & { readonly agent: string }) {
  const label = crawlerLabel(agent);
  return (
    <div className="seo-row robots-choice-row robots-single">
      <span className="seo-row-name" title={agent}>
        <span className="seo-row-text">{label}</span>
      </span>
      <AccessChooser name={label} value={crawlerChoice(outline, agent)} disabled={disabled} onChoose={(access) => onChoose([agent], access, label)} />
    </div>
  );
}

function KindCard(props: CrawlerAccessProps & { readonly kind: CrawlerKind; readonly title: string; readonly help: string }) {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  const agents = crawlersOf(props.kind).map((crawler) => crawler.agent);
  return (
    <div className="seo-card">
      <div className="seo-row robots-choice-row">
        <button
          type="button"
          className="seo-icon-button"
          aria-expanded={open}
          aria-label={translate('seo.robots.expand', { name: props.title })}
          onClick={() => setOpen(!open)}
        >
          {open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
        </button>
        <span className="seo-row-name">
          <span className="seo-row-text">{props.title}</span>
          <InfoHint text={props.help} />
        </span>
        <AccessChooser
          name={props.title}
          value={kindChoice(props.outline, agents)}
          disabled={props.disabled}
          onChoose={(access) => props.onChoose(agents, access, props.title)}
        />
      </div>
      {open && agents.map((agent) => <CrawlerRow key={agent} agent={agent} outline={props.outline} disabled={props.disabled} onChoose={props.onChoose} />)}
    </div>
  );
}

export function CrawlerAccess({ outline, disabled, onChoose }: CrawlerAccessProps) {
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
      <div className="seo-card">
        <div className="seo-row robots-choice-row">
          <span className="seo-row-name robots-everyone">
            <span className="seo-row-text">{everyone}</span>
            <InfoHint text={translate('seo.robots.everyoneHelp')} />
          </span>
          <AccessChooser
            everyone
            name={everyone}
            value={crawlerChoice(outline, '*')}
            disabled={disabled}
            onChoose={(access) => onChoose(['*'], access, everyone)}
          />
        </div>
      </div>
      {KINDS.map(({ kind, title, help }) => (
        <KindCard key={kind} kind={kind} title={translate(title)} help={translate(help)} outline={outline} disabled={disabled} onChoose={onChoose} />
      ))}
      {others.length > 0 && (
        <div className="seo-card">
          <div className="seo-muted">{translate('seo.robots.other')}</div>
          {others.map((agent) => (
            <CrawlerRow key={agent} agent={agent} outline={outline} disabled={disabled} onChoose={onChoose} />
          ))}
        </div>
      )}
      {!disabled && (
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
