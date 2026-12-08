// An FTP host's settings. The server, port, protocol and folder are committed with the project; the username and
// password are each person's own, kept sealed on this computer like a deploy link, and only the server's name ever
// comes back to the screen.
import { FTP_PROTOCOLS, type CustomHosting, type FtpProtocol } from '../../../shared/properties/publishConfig';
import { isFtpMaskFor, type DeployLinkState } from '../../../shared/properties/publishDeployLink';
import Dropdown from '../../ui/Dropdown';
import { CheckBox } from '../../ui/CheckBox';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { FieldLabel, TextField } from './publishFields';
import { useIsInvalidPublishField } from './publishInvalidField';
import { EMPTY_LINK_DRAFT, type LinkDraft } from './useCustomHostInfo';

type FtpHosting = Extract<CustomHosting, { readonly deploy: 'ftp' }>;

interface Props {
  readonly custom: FtpHosting;
  readonly change: (custom: FtpHosting) => void;
  /** Absent while the saved state is being read. */
  readonly state: DeployLinkState | undefined;
  readonly draft: LinkDraft;
  readonly changeDraft: (draft: LinkDraft) => void;
  readonly remove: () => void;
}

const PROTOCOL_LABELS = { ftps: 'publish.custom.ftp.protocol.ftps', ftp: 'publish.custom.ftp.protocol.ftp' } as const;

export function PublishFtpFields({ custom, change, state, draft, changeDraft, remove }: Props) {
  const translate = useTranslate();
  const invalidHost = useIsInvalidPublishField('ftpHost');
  const invalidPort = useIsInvalidPublishField('ftpPort');
  const saved = state?.kind === 'saved' && isFtpMaskFor(state.mask, custom) ? state : undefined;
  const blocked = state === undefined || state.kind === 'unsupported' || state.kind === 'unavailable';
  return (
    <>
      <div className="publish-field">
        <FieldLabel label={translate('publish.custom.ftp.protocol')} hint={translate('publish.custom.ftp.protocolHint')} />
        <Dropdown<FtpProtocol>
          ariaLabel={translate('publish.custom.ftp.protocol')}
          value={custom.protocol}
          options={FTP_PROTOCOLS.map((protocol) => ({ value: protocol, label: translate(PROTOCOL_LABELS[protocol]) }))}
          menuClassName="publish-dropdown"
          livePreview={false}
          onChange={(protocol) => change({ ...custom, protocol })}
        />
      </div>
      <TextField
        label={translate('publish.custom.ftp.host')}
        value={custom.host}
        placeholder="ftp.example.com" // i18n-ignore: a host name.
        invalid={invalidHost}
        change={(host) => change({ ...custom, host: host.trim() })}
      />
      <TextField
        label={translate('publish.custom.ftp.port')}
        value={custom.port === 0 ? '' : String(custom.port)}
        maxLength={5}
        invalid={invalidPort}
        change={(port) => change({ ...custom, port: Number(port.replace(/\D/g, '')) })}
      />
      <TextField
        label={translate('publish.custom.ftp.directory')}
        hint={translate('publish.custom.ftp.directoryHint')}
        value={custom.remoteDirectory}
        placeholder="/public_html" // i18n-ignore: a folder path.
        maxLength={1024}
        change={(remoteDirectory) => change({ ...custom, remoteDirectory })}
      />
      <div className="publish-field">
        <CheckBox
          label={translate('publish.custom.ftp.cleanup')}
          checked={custom.removeDeletedFiles === true}
          onToggle={() => change({ ...custom, removeDeletedFiles: custom.removeDeletedFiles !== true })}
        />
        <small>{translate('publish.custom.ftp.cleanupHint')}</small>
      </div>
      <div className="publish-field" aria-busy={state === undefined}>
        <FieldLabel label={translate('publish.custom.ftp.login')} hint={translate('publish.custom.ftp.privacy')} />
        {saved !== undefined && !draft.replacing ? (
          <div className="publish-link-saved">
            <output className="publish-link-mask" aria-label={translate('publish.custom.ftp.login')} dir="ltr">
              {saved.mask}
            </output>
            <button type="button" onClick={() => changeDraft({ ...EMPTY_LINK_DRAFT, replacing: true })}>
              {translate('publish.custom.link.replace')}
            </button>
            <button type="button" onClick={remove}>
              {translate('publish.custom.link.remove')}
            </button>
          </div>
        ) : (
          <div className="publish-link-saved">
            <input
              aria-label={translate('publish.custom.ftp.username')}
              placeholder={translate('publish.custom.ftp.username')}
              value={draft.username}
              maxLength={256}
              autoComplete="off"
              spellCheck={false}
              dir="ltr"
              disabled={blocked}
              onChange={(event) => changeDraft({ ...draft, username: event.target.value })}
            />
            <input
              type="password"
              aria-label={translate('publish.custom.ftp.password')}
              placeholder={translate('publish.custom.ftp.password')}
              value={draft.text}
              maxLength={512}
              autoComplete="off"
              spellCheck={false}
              dir="ltr"
              disabled={blocked}
              onChange={(event) => changeDraft({ ...draft, text: event.target.value })}
            />
            {draft.replacing && (
              <button type="button" onClick={() => changeDraft(EMPTY_LINK_DRAFT)}>
                {translate('publish.custom.link.keep')}
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}
