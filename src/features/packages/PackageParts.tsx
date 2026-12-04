// "Parts you use" in a package's details window (owner, 2026-12-02): what of the package the site's code imports, read
// by the uses scan (importParts.ts): a subpath such as `gsap/SplitText`, a name imported from it, or a GSAP plugin it
// registers. A compact list, most used first, filtered by a field when long: each row says the part and how many
// files use it; its tooltip names them (fileNames.ts); a click opens the first at the import, centred and banded, with
// previous and next for its other places (src/ui/codeRevealFlash.ts). A subpath the installed version does not ship
// carries a quiet warning mark: the package's own files say so, nothing more is claimed. Read-only.
import { useState } from 'react';
import type { PackagePart } from '../../../shared/properties/packages/packagesContract';
import type { CodeReveal } from '../../lib/codeReveal';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { centralIcon } from '../../ui/central/CentralIcon';
import { braces as centralBraces, plug as centralPlug, warning as centralWarning } from '../../ui/central/centralGeometry';
import { SearchField } from '../../ui/SearchField';
import { shortNames } from './fileNames';
import { HoverTip, StatusMark } from './StatusMark';
import { FILTER_CHARS_MAX, openAtOf } from './UsedInFiles';

const PartIcon = centralIcon(centralBraces, 12);
const PluginIcon = centralIcon(centralPlug, 12);
const MissingIcon = centralIcon(centralWarning, 12);

/** Parts listed before a filter field is offered. */
export const PARTS_FILTER_FROM = 8;

function filesText(part: PackagePart): string {
  const names = shortNames(part.files.map((file) => file.path)).map((file) => (file.folders === undefined ? file.name : `${file.folders}/${file.name}`));
  return part.filesMore > 0 ? `${names.join(', ')} …` : names.join(', ');
}

/** The parts whose name holds `query` (any case), in the host's order. */
export function partsMatching(parts: readonly PackagePart[], query: string): readonly PackagePart[] {
  const needle = query.trim().toLowerCase();
  return needle.length === 0 ? parts : parts.filter((part) => part.name.toLowerCase().includes(needle));
}

export function PackageParts({
  parts,
  open,
}: {
  readonly parts: readonly PackagePart[];
  readonly open: ((path: string, at: CodeReveal | undefined) => void) | undefined;
}) {
  const translate = useTranslate();
  const [query, setQuery] = useState('');
  if (parts.length === 0) {
    return undefined;
  }
  const shown = partsMatching(parts, query);
  return (
    <div className="packages-parts" data-parts="" data-plain="file">
      {parts.length > PARTS_FILTER_FROM && (
        <SearchField
          label={translate('packages.details.filterParts')}
          value={query}
          clearLabel={translate('packages.add.clear')}
          className="packages-files-filter"
          onChange={(text) => setQuery(text.slice(0, FILTER_CHARS_MAX))}
        />
      )}
      <div className="packages-parts-list">
        {shown.length === 0 && <span className="packages-empty">{translate('packages.details.noMatch')}</span>}
        {shown.map((part) => {
          const count = part.files.length + part.filesMore;
          const first = part.files[0];
          const inner = (
            <>
              <span className="packages-file-icon">{part.kind === 'plugin' ? <PluginIcon size={12} /> : <PartIcon size={12} />}</span>
              <span className="packages-part-name">{part.name}</span>
              {part.missing && (
                <StatusMark label={translate('packages.parts.missing')} help={translate('packages.parts.missingHelp')} tone="warn">
                  <MissingIcon size={12} />
                </StatusMark>
              )}
              <span className="packages-file-places">{translate('packages.parts.usedIn', { count })}</span>
            </>
          );
          return (
            <HoverTip key={part.name} title={translate('packages.parts.usedIn', { count })} help={filesText(part)} className="packages-part-wrap">
              {open === undefined || first === undefined ? (
                <span className="packages-file-row" data-part={part.name} data-missing={part.missing ? 'true' : 'false'}>
                  {inner}
                </span>
              ) : (
                <button
                  type="button"
                  className="packages-file-row"
                  data-part={part.name}
                  data-missing={part.missing ? 'true' : 'false'}
                  aria-label={translate('packages.parts.open', { part: part.name, file: first.path })}
                  onClick={() => open(first.path, openAtOf(first))}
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
