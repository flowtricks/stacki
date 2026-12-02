// The confirmation a `stacki://` link always gets: what will happen, in plain words, with the real host and the real
// folder main found. Cancel has the focus, so a stray Return never says yes; Open is the blue primary button. While
// the project downloads the dialog stays, says so, and cannot be dismissed (the download is already under way).
import { useEffect, useRef } from 'react';
import Popup from '../../ui/Popup';
import InfoHint from '../../ui/InfoHint';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { DeepLinkOffer } from '../../../shared/ipc/deepLinkChannel';
import './deepLink.css';

/** Frames the focus move waits for the dialog's buttons: about half a second. */
const FOCUS_FRAMES_MAX = 30;

export function DeepLinkDialog(props: {
  readonly offer: DeepLinkOffer;
  readonly opening: boolean;
  readonly onCancel: () => void;
  readonly onOpen: () => void;
}) {
  const translate = useTranslate();
  const { offer, opening } = props;
  const cancelRef = useRef<HTMLButtonElement>(null);
  // Cancel takes the focus once the dialog is up. `showModal` gives it to the first control (the title's tip) as the
  // dialog mounts, which is a render after this one, so the move waits for the button, a frame at a time, bounded.
  useEffect(() => {
    let frames = 0;
    let handle = requestAnimationFrame(function focusCancel() {
      frames += 1;
      const button = cancelRef.current;
      if (button?.isConnected === true) {
        button.focus();
        return;
      }
      if (frames < FOCUS_FRAMES_MAX) {
        handle = requestAnimationFrame(focusCancel);
      }
    });
    return () => cancelAnimationFrame(handle);
  }, [offer.id]);
  const words = dialogWords(offer, translate);
  return (
    <Popup className="modal confirm-dialog deep-link-dialog" role="alertdialog" label={words.title} onClose={props.onCancel} dismissible={!opening}>
      {({ close }) => (
        <>
          <div className="modal-header deep-link-title">
            <span>{words.title}</span>
            <InfoHint text={translate('deepLink.dialog.trust')} />
          </div>
          <div className="modal-body confirm-body">
            <div>{words.body}</div>
            {offer.kind === 'download' && (offer.branch !== undefined || offer.subfolder !== undefined) && (
              <dl className="deep-link-facts">
                {offer.branch !== undefined && (
                  <div>
                    <dt>{translate('deepLink.dialog.branch')}</dt>
                    <dd>{offer.branch}</dd>
                  </div>
                )}
                {offer.subfolder !== undefined && (
                  <div>
                    <dt>{translate('deepLink.dialog.subfolder')}</dt>
                    <dd>{offer.subfolder}</dd>
                  </div>
                )}
              </dl>
            )}
            {opening && (
              <div role="status" className="deep-link-status">
                <span className="mini-spinner" />
                {translate('deepLink.dialog.downloading')}
              </div>
            )}
          </div>
          <div className="modal-footer">
            <button ref={cancelRef} onClick={close} disabled={opening}>
              {translate('ui.cancel')}
            </button>
            <button className="primary" onClick={props.onOpen} disabled={opening}>
              {offer.kind === 'existing' ? translate('deepLink.dialog.existing.confirm') : translate('deepLink.dialog.open')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}

function dialogWords(offer: DeepLinkOffer, translate: ReturnType<typeof useTranslate>): { readonly title: string; readonly body: string } {
  switch (offer.kind) {
    case 'download': {
      const source = `${offer.host}/${offer.repositoryPath}`;
      return {
        title: translate('deepLink.dialog.download.title', { project: offer.projectName, source }),
        body: translate('deepLink.dialog.download.body', { destination: offer.destination }),
      };
    }
    case 'existing': {
      const source = `${offer.host}/${offer.repositoryPath}`;
      return {
        title: translate('deepLink.dialog.existing.title', { project: offer.projectName, source }),
        body: translate('deepLink.dialog.existing.body', { path: offer.projectPath }),
      };
    }
    case 'folder':
      return {
        title: translate('deepLink.dialog.folder.title', { project: offer.projectName }),
        body: translate('deepLink.dialog.folder.body', { path: offer.projectPath }),
      };
    default: {
      const exhaustive: never = offer;
      return exhaustive;
    }
  }
}
