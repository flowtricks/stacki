import { deploysFromStacki, type Hosting, type PublishConfig } from '../../../shared/properties/publishConfig';
import { destinationRequest, type Destination, type PublishRequestTarget } from '../../../shared/properties/publishDestinations';
import { ExternalIcon, GearIcon, UploadCloudIcon } from '../../ui/Icons';
import { PublishProviderIcon } from './PublishProviderIcon';
import type { PublishAvailability } from '../../../shared/properties/publishState';
import { usePublishedSiteURL } from './usePublishedSiteURL';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import { CustomHostOption } from './PublishCustomOption';
import { OpenSiteLink } from './PublishSiteLink';
import { DestinationOption } from './PublishDestinationOption';

interface Props {
  readonly projectPath: string;
  readonly publish: (target: PublishRequestTarget) => void;
  readonly openSettings: () => void;
  readonly availability: PublishAvailability;
  readonly repositoryURL: string | undefined;
  readonly busy: boolean;
  readonly provider: Hosting['provider'];
  readonly config: PublishConfig | undefined;
  /** Added destinations, in the order the menu lists them. */
  readonly destinations: readonly Destination[];
}

export function PublishMenuOptions(props: Props) {
  const translate = useTranslate();
  const { destinations, config } = props;
  const added = destinations.length > 0;
  // With destinations, a production that is GitHub alone is the push row: there is no host to offer a deploy to.
  const gitHubOnly = config !== undefined && config.customHosting === undefined && !deploysFromStacki(config);
  return (
    <>
      <GitHubPushOption availability={props.availability} repositoryURL={props.repositoryURL} busy={props.busy} publish={props.publish} />
      {added && gitHubOnly ? undefined : <HostingDeployOption {...props} />}
      {destinations.map((destination) => (
        <DestinationOption
          key={destination.id}
          destination={destination}
          status={props.availability.destinations?.find((status) => status.id === destination.id)}
          busy={props.busy}
          publish={() => props.publish(destinationRequest(destination.id))}
        />
      ))}
      <hr />
      <button onClick={props.openSettings}>
        <GearIcon />
        <span>{translate('publish.menu.settings')}</span>
      </button>
    </>
  );
}

function HostingDeployOption({ projectPath, availability, busy, publish, provider, config, destinations }: Props) {
  const translate = useTranslate();
  const format = useFormat();
  const url = usePublishedSiteURL(projectPath, config);
  const added = destinations.length > 0;
  if (config?.customHosting !== undefined) {
    return (
      <CustomHostOption
        custom={config.customHosting}
        availability={availability}
        busy={busy}
        publish={() => publish('hosting')}
        url={url}
        hasDestinations={added}
      />
    );
  }
  const current = availability.hosting === 'current';
  const descriptions = {
    current: translate('publish.menu.hostingCurrent'),
    pending: translate('publish.menu.hostingPending'),
    unknown: translate('publish.menu.hostingUnknown'),
    unconfigured: translate('publish.menu.hostingChoose'),
  } as const;
  const status = descriptions[availability.hosting];
  // Last published is shown beside each destination's, so they can be told apart at a glance.
  const publishedAtMs = added ? availability.hostingPublishedAtMs : undefined;
  const title = current ? translate('publish.upToDate') : added ? translate('publish.destination.menu.productionTip') : undefined;
  return (
    <span className="stacki-publish-option stacki-publish-hosting" data-tooltip={title}>
      <button disabled={busy || current} onClick={() => publish('hosting')}>
        {provider === 'none' ? <UploadCloudIcon /> : <PublishProviderIcon provider={provider} />}
        <span>
          {translate(added ? 'publish.destination.menu.production' : 'publish.menu.deploy')}
          <small>
            {publishedAtMs === undefined
              ? status
              : translate('publish.destination.menu.published', { status, time: format.formatRelativeTime(publishedAtMs, Date.now()) })}
          </small>
        </span>
      </button>
      {url !== undefined && <OpenSiteLink url={url} label={translate('publish.menu.openSite')} />}
    </span>
  );
}

function GitHubPushOption({ availability, repositoryURL, busy, publish }: Pick<Props, 'availability' | 'repositoryURL' | 'busy' | 'publish'>) {
  const translate = useTranslate();
  const current = availability.github === 'current';
  const details = availability.githubPush;
  // A new branch without commits of its own has nothing to count, yet it can still be pushed: only `current` disables the row.
  const description =
    current || details?.commits === 0
      ? translate('publish.menu.noChangesToPush')
      : details === undefined
        ? translate('publish.menu.commitsUnavailable')
        : translate('publish.menu.commitsToPush', { count: details.commits });
  return (
    <span className="stacki-publish-option stacki-publish-github" data-tooltip={current ? translate('publish.upToDate') : undefined}>
      <button disabled={busy || current} onClick={() => publish('github')}>
        <PublishProviderIcon provider="github" />
        <span>
          {translate('publish.menu.pushToGitHub')}
          <small>{description}</small>
        </span>
      </button>
      {repositoryURL !== undefined && (
        <a
          className="stacki-publish-repository"
          href={repositoryURL}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={translate('publish.menu.openRepository')}
          data-tooltip={translate('publish.menu.openRepository')}
        >
          <ExternalIcon size={12} />
        </a>
      )}
    </span>
  );
}
