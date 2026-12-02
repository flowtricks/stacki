// "Parts you use" in an opened package (owner, 2026-12-02): what of the package the site's code imports, read by the
// uses scan (importParts.ts): a subpath such as `gsap/SplitText`, a name imported from it, or a GSAP plugin it
// registers. Each chip says the part and how many files use it; its tooltip names them (fileNames.ts); a click opens
// the first. A subpath the installed version does not ship carries a quiet warning mark: the package's own files say
// so, nothing more is claimed. Read-only.
import type { PackagePart } from '../../../shared/properties/packages/packagesContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { centralIcon } from '../../ui/central/CentralIcon';
import { braces as centralBraces, plug as centralPlug, warning as centralWarning } from '../../ui/central/centralGeometry';
import { shortNames } from './fileNames';
import { HoverTip, StatusMark } from './StatusMark';

const PartIcon = centralIcon(centralBraces, 12);
const PluginIcon = centralIcon(centralPlug, 12);
const MissingIcon = centralIcon(centralWarning, 12);

function filesText(part: PackagePart): string {
  const names = shortNames(part.files).map((file) => (file.folders === undefined ? file.name : `${file.folders}/${file.name}`));
  return part.filesMore > 0 ? `${names.join(', ')} …` : names.join(', ');
}

export function PackageParts({ parts, open }: { readonly parts: readonly PackagePart[]; readonly open: ((path: string) => void) | undefined }) {
  const translate = useTranslate();
  if (parts.length === 0) {
    return undefined;
  }
  return (
    <div className="packages-parts" data-parts="">
      <span className="packages-detail-label">{translate('packages.parts.title')}</span>
      <div className="packages-chips">
        {parts.map((part) => {
          const count = part.files.length + part.filesMore;
          const first = part.files[0];
          const inner = (
            <>
              {part.kind === 'plugin' ? <PluginIcon size={12} /> : <PartIcon size={12} />}
              <span className="packages-chip-name">{part.name}</span>
              <span className="packages-chip-count">{count}</span>
              {part.missing && (
                <StatusMark label={translate('packages.parts.missing')} help={translate('packages.parts.missingHelp')} tone="warn">
                  <MissingIcon size={12} />
                </StatusMark>
              )}
            </>
          );
          return (
            <HoverTip key={part.name} title={translate('packages.parts.usedIn', { count })} help={filesText(part)} className="packages-chip-wrap">
              {open === undefined || first === undefined ? (
                <span className="packages-use-chip" data-part={part.name} data-missing={part.missing ? 'true' : 'false'}>
                  {inner}
                </span>
              ) : (
                <button
                  type="button"
                  className="packages-use-chip"
                  data-part={part.name}
                  data-missing={part.missing ? 'true' : 'false'}
                  aria-label={translate('packages.parts.open', { part: part.name, file: first })}
                  onClick={() => open(first)}
                >
                  {inner}
                </button>
              )}
            </HoverTip>
          );
        })}
      </div>
    </div>
  );
}

/** The parts as words, for the row's tooltip only ("Parts: SplitText, ScrollTrigger"). */
export function partsSummary(parts: readonly PackagePart[]): string | undefined {
  return parts.length === 0 ? undefined : parts.map((part) => part.name).join(', ');
}
