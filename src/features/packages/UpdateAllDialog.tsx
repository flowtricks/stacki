// "Update packages": every update the last check found, in one window (docs/packages-panel.md). Small updates (minor
// or patch) come first and are ticked; major ones are listed apart under their own "?", never ticked for you. Each
// row is one line: a tick, the logo, the name (cut with an ellipsis), and the version change in the app's mono. The
// button says what happens: with only small updates ticked it runs at once (one save point, one test build, one
// undo step, Undo in the toast); with a major one ticked it opens "Review changes" first. The list scrolls inside
// the window with a stable gutter, so a project with many updates never pushes the buttons out of view.
import { useId, useState } from 'react';
import { shortVersion } from '../../../shared/properties/packages/semver';
import { useTranslate } from '../../lib/i18n/useTranslate';
import Popup from '../../ui/Popup';
import { helped, PackagesHelp, plain } from './helpTopics';
import { PackageLogo } from './PackageLogo';
import { changeOfPicks, defaultPicks, picksNeedReview, type UpdateCandidate } from './updatePicks';
import type { PackageChange } from '../../../shared/properties/packages/packagesContract';

function PickRow({ candidate, picked, onToggle }: { readonly candidate: UpdateCandidate; readonly picked: boolean; readonly onToggle: () => void }) {
  const id = useId();
  return (
    <label className="packages-pick" data-pick={candidate.name} data-kind={candidate.kind} htmlFor={id}>
      <input id={id} type="checkbox" checked={picked} onChange={onToggle} {...plain('pick')} />
      <PackageLogo name={candidate.name} />
      <span className="packages-pick-name">{candidate.name}</span>
      <span className="packages-pick-versions" dir="ltr">
        <span className="packages-pick-from">{shortVersion(candidate.from)}</span>
        <span aria-hidden="true">→</span>
        <span className="packages-pick-to">{shortVersion(candidate.to)}</span>
      </span>
    </label>
  );
}

export function UpdateAllDialog({
  candidates,
  onRun,
  onReview,
  onClose,
}: {
  readonly candidates: readonly UpdateCandidate[];
  /** Runs small updates at once; resolves true when the run started. */
  readonly onRun: (change: PackageChange) => Promise<boolean>;
  /** Opens "Review changes" for a change with a major update in it. */
  readonly onReview: (change: PackageChange) => void;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const titleId = useId();
  const [picks, setPicks] = useState<ReadonlySet<string>>(() => defaultPicks(candidates));
  const [starting, setStarting] = useState(false);
  const small = candidates.filter((candidate) => candidate.kind === 'small');
  const major = candidates.filter((candidate) => candidate.kind === 'major');
  const change = changeOfPicks(candidates, picks);
  const review = picksNeedReview(candidates, picks);
  const toggle = (name: string): void => {
    const next = new Set(picks);
    if (next.has(name)) {
      next.delete(name);
    } else {
      next.add(name);
    }
    setPicks(next);
  };
  const row = (candidate: UpdateCandidate) => (
    <PickRow key={candidate.name} candidate={candidate} picked={picks.has(candidate.name)} onToggle={() => toggle(candidate.name)} />
  );
  return (
    <Popup className="modal packages-update-dialog" role="dialog" labelledBy={titleId} onClose={onClose}>
      {({ close, finish }) => (
        <>
          <div className="modal-header packages-update-head">
            <span id={titleId}>{translate('packages.updateAll.title')}</span>
            <PackagesHelp topic="updateRisk" />
          </div>
          <div className="modal-body packages-update-body" data-update-all="">
            {small.length > 0 && (
              <section className="packages-update-group" data-group="small" aria-label={translate('packages.updateAll.small')}>
                <h3 className="packages-update-group-title">
                  {translate('packages.updateAll.small')}
                  <PackagesHelp topic="updateKinds" />
                </h3>
                {small.map(row)}
              </section>
            )}
            {major.length > 0 && (
              <section className="packages-update-group" data-group="major" aria-label={translate('packages.updateAll.major')}>
                <h3 className="packages-update-group-title">
                  {translate('packages.updateAll.major')}
                  <PackagesHelp topic="updateKinds" />
                </h3>
                {major.map(row)}
              </section>
            )}
          </div>
          <div className="modal-footer">
            <button type="button" {...plain('cancel')} onClick={close}>
              {translate('packages.cancelButton')}
            </button>
            <button
              type="button"
              className="primary"
              data-action="update-all"
              disabled={change === undefined || starting}
              {...helped('undo')}
              onClick={() => {
                if (change === undefined) {
                  return;
                }
                if (review) {
                  finish(() => {
                    onClose();
                    onReview(change);
                  });
                  return;
                }
                setStarting(true);
                void onRun(change).then((started) => {
                  setStarting(false);
                  if (started) {
                    close();
                  }
                });
              }}
            >
              {review ? translate('packages.updateAll.review', { count: picks.size }) : translate('packages.updateAll.run', { count: picks.size })}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}
