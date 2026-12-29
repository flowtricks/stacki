// What a person should know before a package change runs, at the top of its review: a version Stacki has not been tested
// with, and the settings file a new Cloudflare adapter needs, with every setting that could not be carried into it by
// name. One change can have both, and they are said together, in the review it already has.
import type { ReactNode } from 'react';
import type { LeftSetting } from '../../../shared/properties/packages/leftSetting';
import type { PlanNotice } from '../../../shared/properties/packages/packagesContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CodeInline } from '../../ui/CodeBlock';
import { centralIcon } from '../../ui/central/CentralIcon';
import { warning as centralWarning } from '../../ui/central/centralGeometry';

const WarningIcon = centralIcon(centralWarning, 12);

export function PlanNotices({ notices }: { readonly notices: readonly PlanNotice[] }) {
  return (
    <>
      {notices.map((notice) => (
        <Notice key={notice.kind === 'untested-version' ? notice.name : notice.kind} notice={notice} />
      ))}
    </>
  );
}

function Notice({ notice }: { readonly notice: PlanNotice }) {
  const translate = useTranslate();
  switch (notice.kind) {
    case 'untested-version':
      return (
        <NoticeBox kind={notice.kind}>{translate('packages.notice.untested', { name: notice.name, version: notice.version, tested: notice.tested })}</NoticeBox>
      );
    case 'cloudflare-config':
      return (
        <NoticeBox kind={notice.kind} left={notice.left}>
          {translate('packages.notice.cloudflareCreate', { file: notice.source })}
        </NoticeBox>
      );
    case 'cloudflare-config-failed':
      return (
        <NoticeBox kind={notice.kind}>
          {translate(notice.reason === 'unreadable' ? 'packages.notice.cloudflareUnreadable' : 'packages.notice.cloudflareFailed', { file: notice.source })}
        </NoticeBox>
      );
    default: {
      const exhaustive: never = notice;
      return exhaustive;
    }
  }
}

function NoticeBox({ kind, left = [], children }: { readonly kind: PlanNotice['kind']; readonly left?: readonly LeftSetting[]; readonly children: ReactNode }) {
  const translate = useTranslate();
  return (
    <div className="source-impact packages-notice" data-notice={kind}>
      <span className="packages-notice-words">
        <WarningIcon size={12} />
        <span>{children}</span>
      </span>
      {left.length > 0 && (
        <>
          <span className="source-impact-title">{translate('packages.notice.left')}</span>
          <ul className="packages-notice-left">
            {left.map((setting) => (
              <li key={`${setting.path} ${setting.reason.kind}`}>
                <CodeInline text={shownPath(setting)} />
                <span>{setting.reason.kind === 'secret' ? translate('packages.notice.leftSecret') : <ToolWords text={setting.reason.text} />}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** The tool names several settings that share one reason as `alias,define,dev`; a name Stacki made is one setting. */
function shownPath({ path, reason }: LeftSetting): string {
  return reason.kind === 'tool' ? path.split(/,\s*/).join(', ') : path;
}

/** Cloudflare's own sentence, in English as the tool prints it, with the names it puts in backticks shown as code. */
function ToolWords({ text }: { readonly text: string }) {
  return (
    <span lang="en" dir="ltr">
      {text.split('`').map((part, index) => (index % 2 === 0 ? part : <CodeInline key={`${String(index)} ${part}`} text={part} />))}
    </span>
  );
}
