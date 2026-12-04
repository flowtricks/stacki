// The top of the Sitemap panel, two calm lines that never wrap:
//
//   [plug  @astrojs/sitemap] (?)                          [{}] [⋯]
//   [Out of date] (?)  22 pages · 4 hours ago          [↻ Rebuild]
//
// The first says where the sitemap comes from, as a small chip whose tip holds everything else (how it is made, what
// code decides, the notes), with the '?' saying what a sitemap is for; `{}` (the code that sets it up) and the `⋯`
// of every other tool end it. The second, only when a real sitemap is shown, says how far it can be trusted (a state
// chip with its '?'), its count and age, and the one action: a blue Rebuild that stays blue, busy while a build runs.
// A failed build leaves a small warning mark beside it whose tip holds what went wrong; the toast said it once.
// Each part has a fixed size except the chip's words and the facts, which give way with an ellipsis, so a 280px
// panel keeps everything on its line.
import type { ReactNode } from 'react';
import { assert } from '../../../shared/core/assert';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { MoreIcon, RefreshIcon, WarningTriangleIcon } from '../../ui/Icons';
import { CODE_BRACE_BOX_CLASS, CODE_BRACE_ICON_PX, CodeBraceButton } from '../../ui/CodeBraceButton';
import Menu, { useMenuTrigger, type MenuEntry } from '../../ui/Menu';
import TipAnchor from '../../ui/TipAnchor';
import { SitemapHelp } from './SitemapHelp';
import type { SitemapFreshness, SitemapRebuild } from './sitemapStatus';

/** The most entries the `⋯` holds: versions, file, copy, settings, paths, refresh, start, code, robots. */
const MENU_ENTRIES_MAX = 14;

export interface SitemapSourceChip {
  readonly label: string;
  readonly icon: ReactNode;
  /** Everything else about where it comes from, in the chip's tip; empty when there is nothing more to say. */
  readonly tip: string;
  /** Something in the tip asks for a look (a conflict, no site address): the chip wears a warning mark. */
  readonly warn: boolean;
}

export interface SitemapFacts {
  /** Undefined for a plain file, which has no build to trust or redo. */
  readonly freshness: SitemapFreshness | undefined;
  /** "22 pages · 4 hours ago". */
  readonly text: string;
  readonly rebuild: SitemapRebuild;
  readonly onRebuild: (() => void) | undefined;
  /** What the last build said when it failed. */
  readonly failure: string | undefined;
}

export interface SitemapHeaderProps {
  readonly source: SitemapSourceChip | undefined;
  readonly code: { readonly on: boolean; readonly toggle: () => void } | undefined;
  readonly menu: readonly MenuEntry[];
  readonly facts: SitemapFacts | undefined;
}

const FRESHNESS_WORDS: Readonly<Record<SitemapFreshness, { readonly label: MessageKey; readonly help: MessageKey }>> = {
  live: { label: 'sitemapPanel.state.live', help: 'sitemapPanel.help.live' },
  current: { label: 'sitemapPanel.state.current', help: 'sitemapPanel.help.current' },
  stale: { label: 'sitemapPanel.state.stale', help: 'sitemapPanel.help.stale' },
  earlier: { label: 'sitemapPanel.state.earlier', help: 'sitemapPanel.help.earlier' },
};

function HeaderMenu({ entries }: { readonly entries: readonly MenuEntry[] }) {
  const translate = useTranslate();
  const menu = useMenuTrigger();
  if (entries.length === 0) {
    return undefined;
  }
  const label = translate('seo.generated.more');
  return (
    <>
      <TipAnchor text={label}>
        <button
          ref={menu.ref}
          type="button"
          className={`${CODE_BRACE_BOX_CLASS} sitemap-head-more`}
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={menu.open}
          data-seo-menu
          onClick={menu.toggle}
        >
          <MoreIcon size={CODE_BRACE_ICON_PX} />
        </button>
      </TipAnchor>
      <Menu open={menu.open} anchor={menu.anchor} entries={entries} label={label} placement="below-end" widthPxMin={220} onClose={menu.close} />
    </>
  );
}

export function FailureMark({ failure }: { readonly failure: string | undefined }) {
  const translate = useTranslate();
  if (failure === undefined) {
    return undefined;
  }
  return (
    <TipAnchor text={failure} className="sitemap-failed-anchor">
      <span className="sitemap-failed" role="img" aria-label={translate('sitemapPanel.build.failed')} tabIndex={0} data-sitemap-failed>
        <WarningTriangleIcon size={14} />
      </span>
    </TipAnchor>
  );
}

/** The one primary action: blue, and blue it stays; while a build runs it pulses and does nothing. */
export function BuildAction({
  words,
  busy,
  onBuild,
  icon,
}: {
  readonly words: string;
  readonly busy: boolean;
  readonly onBuild: (() => void) | undefined;
  readonly icon: boolean;
}) {
  const translate = useTranslate();
  return (
    <TipAnchor text={translate(busy ? 'seo.generated.building' : 'sitemapPanel.build.help')} className="sitemap-build-anchor">
      <button
        type="button"
        className={busy ? 'primary sitemap-build is-busy' : 'primary sitemap-build'}
        aria-disabled={busy}
        aria-busy={busy}
        data-seo-build={busy ? 'building' : 'build'}
        onClick={busy ? undefined : onBuild}
      >
        {icon && <RefreshIcon size={12} />}
        <span className="sitemap-build-words">{busy ? translate('seo.generated.buildingShort') : words}</span>
        {/* Busy: a thin bar moving along the button's foot, its fill still blue (never greyed, never dimmed). */}
        {busy && <span className="sitemap-build-progress" aria-hidden="true" />}
      </button>
    </TipAnchor>
  );
}

/**
 * While a rebuild runs: one compact status line under the facts, with a thin bar that moves (the build reports no
 * steps, so the bar says it is working, not how far). The pages under it stay as they were.
 */
function BuildProgress() {
  const translate = useTranslate();
  return (
    <div className="sitemap-progress" role="status" data-sitemap-progress>
      <span className="sitemap-progress-text">{translate('seo.generated.building')}</span>
      <span className="sitemap-progress-track" aria-hidden="true">
        <span className="sitemap-progress-bar" />
      </span>
    </div>
  );
}

function FactsLine({ facts }: { readonly facts: SitemapFacts }) {
  const translate = useTranslate();
  // While a rebuild runs, the sitemap still shown is the last one: it reads as out of date until the new one lands.
  const freshness = facts.rebuild === 'busy' && facts.freshness !== undefined ? 'stale' : facts.freshness;
  return (
    <div className="sitemap-facts" data-sitemap-facts>
      {freshness !== undefined && (
        <span className="sitemap-state">
          <span className={freshness === 'stale' ? 'sitemap-state-chip is-warn' : 'sitemap-state-chip'} data-sitemap-state-chip={freshness}>
            {translate(FRESHNESS_WORDS[freshness].label)}
          </span>
          <SitemapHelp text={translate(FRESHNESS_WORDS[freshness].help)} topic={`state-${freshness}`} />
        </span>
      )}
      <span className="sitemap-facts-text" data-sitemap-facts-text>
        {facts.text}
      </span>
      <FailureMark failure={facts.failure} />
      {facts.rebuild !== 'none' && <BuildAction words={translate('seo.generated.rebuild')} busy={facts.rebuild === 'busy'} onBuild={facts.onRebuild} icon />}
    </div>
  );
}

export function SitemapHeader({ source, code, menu, facts }: SitemapHeaderProps) {
  const translate = useTranslate();
  assert(menu.length <= MENU_ENTRIES_MAX, 'The header menu holds a handful of tools');
  return (
    <div className="sitemap-head" data-seo-status>
      <div className="sitemap-head-row">
        <div className="sitemap-source">
          {source !== undefined && (
            <TipAnchor text={source.tip === '' ? undefined : source.tip} className="sitemap-source-anchor">
              <span className="sitemap-source-chip" tabIndex={0} data-sitemap-source data-seo-sentence>
                <span className="sitemap-source-icon" aria-hidden="true">
                  {source.icon}
                </span>
                <span className="sitemap-source-label">{source.label}</span>
                {source.warn && (
                  <span className="sitemap-source-warn" aria-hidden="true">
                    <WarningTriangleIcon size={12} />
                  </span>
                )}
              </span>
            </TipAnchor>
          )}
          <SitemapHelp text={translate('sitemapPanel.help.sitemap')} topic="sitemap" />
        </div>
        {code !== undefined && (
          <CodeBraceButton
            label={translate('sitemapPanel.code.show')}
            tip={translate(code.on ? 'seo.code.hide' : 'sitemapPanel.code.show')}
            pressed={code.on}
            className="sitemap-head-code"
            marker="data-seo-code-toggle"
            onClick={code.toggle}
          />
        )}
        <HeaderMenu entries={menu} />
      </div>
      {facts !== undefined && <FactsLine facts={facts} />}
      {facts?.rebuild === 'busy' && <BuildProgress />}
    </div>
  );
}
