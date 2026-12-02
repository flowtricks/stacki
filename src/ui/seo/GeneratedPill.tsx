// What the person is looking at, always on screen for a file made by code: one pill (Live, Preview, Approximate,
// Built result with its age and a tick, Last build with its age) whose tip says what that means. Where more than
// one version can be shown, the pill is also the switch: it opens a menu headed "Showing", so it never reads as a
// mystery dropdown. A build that no longer matches the project adds a quiet "Out of date", explained in its tip.
import { useEffect, useState } from 'react';
import { assert } from '../../../shared/core/assert';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CheckIcon, ChevronDownIcon } from '../Icons';
import Menu, { useMenuTrigger, type MenuEntry } from '../Menu';
import TipAnchor from '../TipAnchor';
import type { OriginTag, ResultChoice } from './generatedChoice';
import type { BuildFreshness } from './useGenerated';

/** How often an age on screen is worked out again: a minute is the smallest step it names. */
const CLOCK_TICK_MS = 30_000;
const VERSIONS_MAX = 3;

/** The time now, again every half minute, so "2 minutes ago" stays true while the editor is open. */
export function useNow(): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), CLOCK_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return nowMs;
}

export interface PillVersion {
  readonly value: ResultChoice;
  readonly label: string;
}

function PillFace({ tag, switchable }: { readonly tag: OriginTag; readonly switchable: boolean }) {
  return (
    <>
      {tag.kind === 'built' && <CheckIcon size={12} />}
      <span className="seo-pill-label">{tag.label}</span>
      {switchable && <ChevronDownIcon size={12} />}
    </>
  );
}

export function GeneratedPill(props: {
  readonly tag: OriginTag;
  readonly versions: readonly PillVersion[];
  readonly choice: ResultChoice | undefined;
  readonly built: BuildFreshness | undefined;
  readonly onChoice: (choice: ResultChoice) => void;
}) {
  const translate = useTranslate();
  const menu = useMenuTrigger();
  const { tag, versions } = props;
  assert(versions.length <= VERSIONS_MAX, 'A result, the editor’s own list and a last build at most');
  const switchable = versions.length > 1;
  const className = tag.tone === 'warn' ? 'seo-pill seo-pill-warn' : 'seo-pill';
  const entries: readonly MenuEntry[] = [
    { kind: 'heading', id: 'showing', label: translate('seo.generated.showing') },
    ...versions.map((version): MenuEntry => ({
      kind: 'item',
      id: version.value,
      label: version.label,
      checked: version.value === props.choice,
      onSelect: () => props.onChoice(version.value),
    })),
  ];
  return (
    <span className="seo-pills" data-seo-pills>
      <TipAnchor text={tag.tip} className="seo-tag-anchor">
        {switchable ? (
          <button
            ref={menu.ref}
            type="button"
            className={`${className} seo-pill-switch`}
            aria-label={translate('seo.generated.showingLabel', { label: tag.label })}
            aria-haspopup="menu"
            aria-expanded={menu.open}
            data-seo-tag={tag.kind}
            onClick={menu.toggle}
          >
            <PillFace tag={tag} switchable />
          </button>
        ) : (
          <span className={className} tabIndex={0} data-seo-tag={tag.kind}>
            <PillFace tag={tag} switchable={false} />
          </span>
        )}
      </TipAnchor>
      {switchable && (
        <Menu
          open={menu.open}
          anchor={menu.anchor}
          entries={entries}
          label={translate('seo.generated.showing')}
          placement="below-start"
          widthPxMin={180}
          onClose={menu.close}
        />
      )}
      {props.built === 'stale' && tag.kind === 'built' && (
        <TipAnchor text={translate('seo.generated.staleHelp')} className="seo-tag-anchor">
          <span className="seo-pill seo-pill-quiet" tabIndex={0} data-seo-stale>
            {translate('seo.generated.stale')}
          </span>
        </TipAnchor>
      )}
    </span>
  );
}
