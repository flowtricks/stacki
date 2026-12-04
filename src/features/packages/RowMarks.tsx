// A row's status marks, drawn: one small icon each, its words as its name and tooltip (packageMarks.ts says which).
import type { Translator } from '../../lib/i18n/localeContext';
import { shortVersion } from '../../../shared/properties/packages/semver';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { centralIcon } from '../../ui/central/CentralIcon';
import {
  arrowUp as centralArrowUp,
  circle as centralCircle,
  download as centralDownload,
  shieldSearch as centralShield,
  warning as centralWarning,
} from '../../ui/central/centralGeometry';
import type { RowMark } from './packageMarks';
import { SEVERITY_KEYS } from './packagesText';
import { StatusMark, type MarkTone } from './StatusMark';

const SecurityIcon = centralIcon(centralShield, 12);
const WarningIcon = centralIcon(centralWarning, 12);
const UpdateIcon = centralIcon(centralArrowUp, 12);
const MissingIcon = centralIcon(centralDownload, 12);
const NoUseIcon = centralIcon(centralCircle, 12);

interface MarkWords {
  readonly label: string;
  readonly help: string | undefined;
  readonly tone: MarkTone;
}

export function markWords(translate: Translator, mark: RowMark): MarkWords {
  switch (mark.kind) {
    case 'security':
      return {
        label: translate('packages.mark.security', { count: mark.count, severity: translate(SEVERITY_KEYS[mark.severity]) }),
        help: translate('packages.health.securityHelp'),
        tone: 'danger',
      };
    case 'warning':
      return { label: translate('packages.mark.warning', { count: mark.count }), help: translate('packages.health.warningsHelp'), tone: 'warn' };
    case 'update':
      return mark.update === 'major'
        ? { label: translate('packages.mark.major', { version: mark.version }), help: translate('packages.majorHelp'), tone: 'update' }
        : { label: translate('packages.mark.small', { version: mark.version }), help: undefined, tone: 'update' };
    case 'not-installed':
      return { label: translate('packages.warning.notInstalled'), help: translate('packages.block.notInstalledHelp'), tone: 'warn' };
    case 'no-use':
      return { label: translate('packages.noUse'), help: translate('packages.noUseHelp'), tone: 'quiet' };
    default: {
      const exhaustive: never = mark;
      return exhaustive;
    }
  }
}

function MarkIcon({ mark }: { readonly mark: RowMark }) {
  switch (mark.kind) {
    case 'security':
      return <SecurityIcon size={12} />;
    case 'warning':
      return <WarningIcon size={12} />;
    case 'update':
      // The one mark with words: an update badge names the version it brings ("↑ 3.13"), so it reads at a glance.
      return (
        <span className="packages-badge" data-update={mark.update}>
          <UpdateIcon size={10} />
          <span className="packages-badge-version">{shortVersion(mark.version)}</span>
        </span>
      );
    case 'not-installed':
      return <MissingIcon size={12} />;
    case 'no-use':
      return <NoUseIcon size={12} />;
    default: {
      const exhaustive: never = mark;
      return exhaustive;
    }
  }
}

export function RowMarks({ marks }: { readonly marks: readonly RowMark[] }) {
  const translate = useTranslate();
  if (marks.length === 0) {
    return undefined;
  }
  return (
    <span className="packages-marks">
      {marks.map((mark) => {
        const words = markWords(translate, mark);
        return (
          <StatusMark key={mark.kind} label={words.label} help={words.help} tone={words.tone}>
            <MarkIcon mark={mark} />
          </StatusMark>
        );
      })}
    </span>
  );
}
