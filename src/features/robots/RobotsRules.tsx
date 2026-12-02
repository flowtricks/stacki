// The path rules, one card per group of the file: block or allow, which path, and a picker over the site's own
// pages and folders (with a typed path for anything else). Read only, each rule is plain words: Block /private/.
import { crawlerLabel } from '../../../shared/properties/seo/robots/robotsCrawlers';
import type { RobotsGroup, RobotsOutline } from '../../../shared/properties/seo/robots/robotsDocument';
import type { RobotsEdit } from '../../../shared/properties/seo/robots/robotsEdits';
import { robotsPath } from '../../../shared/properties/seo/seoValues';
import { useTranslate } from '../../lib/i18n/useTranslate';
import Dropdown from '../../ui/Dropdown';
import { CloseIcon, PlusIcon, TrashIcon } from '../../ui/Icons';
import { SeoCommitField } from '../../ui/seo/SeoAddField';
import { SeoChip, SeoSection } from '../../ui/seo/SeoFrame';
import type { PathChoice } from './robotsModel';

export interface RobotsRulesProps {
  readonly outline: RobotsOutline;
  readonly paths: readonly PathChoice[];
  /** Rules are shown as words, not fields: a file code makes, or a person who may not change it. */
  readonly readOnly: boolean;
  readonly onEdit: (edit: RobotsEdit) => void;
}

const PICKER_ROWS_MAX = 100;

function isRobotsPath(value: string): boolean {
  try {
    robotsPath(value);
    return true;
  } catch {
    return false;
  }
}

function AddRule({ paths, group, onEdit }: Omit<RobotsRulesProps, 'outline' | 'readOnly'> & { readonly group: number }) {
  const translate = useTranslate();
  const add = (path: string): void => {
    if (path !== '') {
      onEdit({ op: 'add-rule', group, kind: 'disallow', path });
    }
  };
  return (
    <Dropdown<string>
      className="robots-add-rule"
      ariaLabel={translate('seo.robots.rule.add')}
      value=""
      placeholder={translate('seo.robots.rule.add')}
      searchable
      searchPlaceholder={translate('seo.robots.rule.search')}
      rowsMax={PICKER_ROWS_MAX}
      menuWidthMin={240}
      options={paths.map((choice) => ({
        value: choice.path,
        label: choice.path,
        ...(choice.folder ? { hint: translate('seo.robots.rule.folder') } : {}),
      }))}
      createRow={{
        label: translate('seo.robots.rule.custom'),
        icon: <PlusIcon size={12} />,
        placeholder: translate('seo.robots.rule.customPlaceholder'),
        validate: (value) => (isRobotsPath(value) ? undefined : translate('seo.input.path')),
        onCreate: (value) => robotsPath(value),
      }}
      onChange={add}
    />
  );
}

function GroupCard({ group, index, paths, readOnly, onEdit }: Omit<RobotsRulesProps, 'outline'> & { readonly group: RobotsGroup; readonly index: number }) {
  const translate = useTranslate();
  const names = group.agents.map((agent) => (agent.name === '*' ? translate('seo.robots.everyone') : crawlerLabel(agent.name))).join(', ');
  const others = group.others.map((other) => `${other.field}: ${other.value}`).join('; ');
  return (
    <div className="seo-card" data-robots-group={index}>
      <div className="seo-row robots-group-head">
        <span className="seo-row-name" title={names}>
          <span className="seo-row-text">{names}</span>
        </span>
        {!readOnly && (
          <button
            type="button"
            className="seo-icon-button"
            aria-label={translate('seo.robots.group.remove')}
            title={translate('seo.robots.group.remove')}
            onClick={() => onEdit({ op: 'remove-group', group: index })}
          >
            <TrashIcon size={12} />
          </button>
        )}
      </div>
      {group.rules.map((rule) =>
        readOnly ? (
          <div className="robots-rule robots-rule-read" key={rule.line} data-robots-rule={rule.kind}>
            <span className={rule.kind === 'disallow' ? 'robots-value robots-value-blocked' : 'robots-value'}>
              {translate(rule.kind === 'disallow' ? 'seo.robots.rule.block' : 'seo.robots.rule.allow')}
            </span>
            <span className="robots-path" title={rule.path}>
              {rule.path}
            </span>
          </div>
        ) : (
          <div className="robots-rule" key={rule.line}>
            <Dropdown<'allow' | 'disallow'>
              ariaLabel={translate('seo.robots.rule.kind')}
              className="robots-kind"
              menuWidthMin={110}
              value={rule.kind}
              disabled={!isRobotsPath(rule.path)}
              options={[
                { value: 'disallow', label: translate('seo.robots.rule.block') },
                { value: 'allow', label: translate('seo.robots.rule.allow') },
              ]}
              onChange={(kind) => onEdit({ op: 'set-rule', line: rule.line, kind, path: rule.path })}
            />
            <SeoCommitField
              label={translate('seo.robots.rule.path')}
              value={rule.path}
              invalid={translate('seo.input.path')}
              parse={robotsPath}
              onCommit={(path) => onEdit({ op: 'set-rule', line: rule.line, kind: rule.kind, path })}
            />
            <button
              type="button"
              className="seo-icon-button"
              aria-label={translate('seo.remove', { name: rule.path || translate('seo.robots.rule.path') })}
              onClick={() => onEdit({ op: 'remove-rule', line: rule.line })}
            >
              <CloseIcon size={12} />
            </button>
          </div>
        ),
      )}
      {others !== '' && (
        <div className="seo-chips">
          <SeoChip label={translate('seo.robots.group.others', { lines: others })} help={translate('seo.robots.group.othersHelp')} />
        </div>
      )}
      {!readOnly && <AddRule paths={paths} group={index} onEdit={onEdit} />}
    </div>
  );
}

export function RobotsRules({ outline, paths, readOnly, onEdit }: RobotsRulesProps) {
  const translate = useTranslate();
  return (
    <SeoSection title={translate('seo.robots.rules')} help={translate('seo.robots.rulesHelp')}>
      {outline.groups.map((group, index) => (
        <GroupCard key={group.agents[0]?.line ?? index} group={group} index={index} paths={paths} readOnly={readOnly} onEdit={onEdit} />
      ))}
      {outline.groups.length === 0 && (
        <>
          <div className="seo-empty-line">{translate('seo.robots.rules.empty')}</div>
          {!readOnly && <AddRule paths={paths} group={0} onEdit={onEdit} />}
        </>
      )}
    </SeoSection>
  );
}
