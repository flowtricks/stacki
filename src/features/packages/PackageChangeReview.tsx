// "Review changes" for one package change, before anything runs: what will happen, in order (save point, the exact
// command, the test build, putting everything back if it fails), package.json and astro.config as they will read,
// and, for a major version, the plain warning first. Install scripts are blocked unless switched on here, with the
// reason in a tip. A removal lists where the package is still used. Starting it closes the window; the run goes on
// in the background.
import { changeNames, type PackageChange, type PackagesPlan, type ScriptsChoice } from '../../../shared/properties/packages/packagesContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CodeBlock, CodeInline } from '../../ui/CodeBlock';
import HelpTip from '../../ui/HelpTip';
import Popup from '../../ui/Popup';
import { ChangeReview as FileChanges } from '../../ui/settingsSource/ChangeReview';
import { Skeleton, SkeletonRows } from '../../ui/Skeleton';
import { Switch } from '../../ui/Switch';
import { SeoChip } from '../../ui/seo/SeoFrame';
import { PlanNotices } from './PlanNotices';
import { USE_KEYS } from './packagesText';

function titleKey(change: PackageChange) {
  switch (change.kind) {
    case 'add':
      return 'packages.review.add' as const;
    case 'update':
      return 'packages.review.update' as const;
    case 'update-many':
      return 'packages.review.updateMany' as const;
    case 'remove':
      return 'packages.review.remove' as const;
    default: {
      const exhaustive: never = change;
      return exhaustive;
    }
  }
}

function Steps({ plan }: { readonly plan: PackagesPlan }) {
  const translate = useTranslate();
  return (
    <ol className="packages-review-steps" data-steps="">
      {plan.savePoint === 'will-save' && (
        <li>
          {translate('packages.review.stepSave')}
          <HelpTip text={translate('packages.review.stepSaveHelp')} />
        </li>
      )}
      <li>
        <div className="packages-review-command">
          {translate('packages.review.stepRun')}
          <CodeBlock text={plan.command} language="shell" label={translate('packages.review.command')} />
        </div>
      </li>
      {plan.integration === 'added' && <li>{translate('packages.review.stepConfig')}</li>}
      <li>
        {translate('packages.review.stepBuild')}
        <HelpTip text={translate('packages.review.stepBuildHelp')} />
      </li>
      <li>{translate('packages.review.stepBack')}</li>
    </ol>
  );
}

export function ChangeReviewDialog({
  change,
  scripts,
  plan,
  look,
  onScripts,
  onCancel,
  onConfirm,
}: {
  readonly change: PackageChange;
  readonly scripts: ScriptsChoice;
  /** Undefined while the host plans it. */
  readonly plan: PackagesPlan | undefined;
  readonly look: boolean;
  readonly onScripts: (scripts: ScriptsChoice) => void;
  readonly onCancel: () => void;
  readonly onConfirm: () => Promise<boolean>;
}) {
  const translate = useTranslate();
  const names = changeNames(change);
  const title = translate(titleKey(change), { name: names[0] ?? '', count: names.length });
  const confirmKey = change.kind === 'add' ? 'packages.add' : change.kind === 'remove' ? 'packages.remove' : 'packages.update';
  return (
    <Popup className="modal packages-review-dialog" role="dialog" label={title} onClose={onCancel}>
      {({ close }) => (
        <>
          <div className="modal-header">{title}</div>
          <div className="modal-body packages-review-body" data-review="">
            {plan === undefined ? (
              <div aria-busy="true" className="packages-review-loading">
                <SkeletonRows count={4} row={(width) => <Skeleton width={`${width}%`} height="18px" />} />
              </div>
            ) : (
              <>
                <div className="seo-chips">
                  {plan.major && <SeoChip tone="warn" label={translate('packages.review.major')} help={translate('packages.majorHelp')} />}
                  {plan.integration === 'code' && (
                    <SeoChip tone="warn" label={translate('packages.review.setInCode')} help={translate('packages.review.setInCodeHelp')} />
                  )}
                </div>
                <PlanNotices notices={plan.notices} />
                <Steps plan={plan} />
                {change.kind !== 'remove' && (
                  <label className="packages-scripts" data-scripts={scripts}>
                    <span className="packages-scripts-label">
                      {translate('packages.review.scripts')}
                      <HelpTip text={translate('packages.review.scriptsHelp')} />
                    </span>
                    <Switch
                      label={translate('packages.review.scripts')}
                      checked={scripts === 'allowed'}
                      onToggle={() => onScripts(scripts === 'allowed' ? 'blocked' : 'allowed')}
                    />
                  </label>
                )}
                {change.kind === 'remove' && plan.uses.length > 0 && (
                  <div className="source-impact" data-impact="uses">
                    <span className="source-impact-title">
                      {translate('packages.review.stillUsed')}
                      <HelpTip text={translate('packages.review.stillUsedHelp')} />
                    </span>
                    <span>{plan.uses.map((use) => translate(USE_KEYS[use])).join(', ')}</span>
                    {plan.useFiles.map((file) => (
                      <CodeInline key={file} text={file} />
                    ))}
                  </div>
                )}
                {plan.files.length > 0 && <FileChanges changes={plan.files} />}
                {plan.snippet !== undefined && (
                  <div className="source-impact" data-impact="snippet">
                    <span className="source-impact-title">{translate('packages.review.snippet')}</span>
                    <CodeBlock text={plan.snippet} language="javascript" label={translate('packages.review.snippet')} />
                  </div>
                )}
              </>
            )}
          </div>
          <div className="modal-footer">
            <button type="button" data-plain="cancel" onClick={close}>
              {translate('packages.cancelButton')}
            </button>
            <button
              type="button"
              className={change.kind === 'remove' ? 'danger' : 'primary'}
              data-help={change.kind === 'remove' ? 'usedIn' : 'updateRisk'}
              disabled={plan === undefined || look}
              onClick={() =>
                void onConfirm().then((started) => {
                  if (started) {
                    close();
                  }
                })
              }
            >
              {translate(confirmKey)}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}
