// A video field (a string marked `stackiVideo` in the site's schema): the
// video's link, uploaded the way an image is. Click the empty tile or drop a
// file on it, and the file goes from this browser straight to the project's
// Bunny Stream library by TUS (src/lib/tusUpload.ts), with its progress and a
// Cancel; the field then holds the link Bunny serves the video at. The main
// process (or the Studio server) only makes the video and signs its upload, so
// a film of any size never passes through Stacki itself. The link can also be
// pasted or edited by hand.

import { useEffect, useRef, useState } from 'react';
import { assert } from '../../../shared/core/assert';
import type { MediaConnection } from '../../../shared/properties/mediaHosting';
import { ticketHeaders } from '../../../shared/properties/mediaHosting';
import { listMediaConnections, startVideoUpload } from '../../ipc/mediaHostingBridge';
import { useTranslate, useTranslateDescribed } from '../../lib/i18n/useTranslate';
import { tusUpload } from '../../lib/tusUpload';
import Dropdown from '../../ui/Dropdown';
import { ErrorToast } from '../../ui/ErrorToast';
import { CloseIcon, TrashIcon, UploadIcon } from '../../ui/Icons';
import type { RemoteValue, RemoteVideo } from '../../../shared/properties/cmsRemoteSchema';
import type { RemoteEditContext } from './RemoteValueEditor';

type Library = Extract<MediaConnection, { readonly kind: 'bunnyStream' }>;

type Upload =
  | { readonly kind: 'idle' }
  | { readonly kind: 'starting'; readonly name: string }
  | { readonly kind: 'sending'; readonly name: string; readonly sent: number; readonly total: number };

const IDLE: Upload = { kind: 'idle' };

export function RemoteVideoField(props: {
  readonly video: RemoteVideo;
  readonly value: RemoteValue | undefined;
  readonly context: RemoteEditContext;
  readonly onChange: (value: RemoteValue | undefined) => void;
}) {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const link = typeof props.value === 'string' ? props.value : '';
  const libraries = useVideoLibraries(props.context.projectPath);
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const library = libraries?.find((candidate) => candidate.id === chosen) ?? libraries?.[0];
  const [upload, setUpload] = useState<Upload>(IDLE);
  const [error, setError] = useState<string | undefined>(undefined);
  const [encoding, setEncoding] = useState(false);
  const [dragging, setDragging] = useState(false);
  const abort = useRef<AbortController | undefined>(undefined);
  const input = useRef<HTMLInputElement>(null);
  // A fresh chooser after each pick, so choosing the same file again is a new upload.
  const [chooser, setChooser] = useState(0);
  // An upload stops with its field: the entry it would write into is no longer open.
  useEffect(() => () => abort.current?.abort(), []);
  const busy = upload.kind !== 'idle';

  const send = async (file: File) => {
    if (library === undefined || busy) {
      return;
    }
    const controller = new AbortController();
    abort.current = controller;
    setError(undefined);
    setEncoding(false);
    setUpload({ kind: 'starting', name: file.name });
    const ticket = await startVideoUpload(props.context.projectPath, library.id, titleOf(file.name));
    if (!ticket.ok) {
      setUpload(IDLE);
      setError(translateDescribed(ticket));
      return;
    }
    try {
      await tusUpload({
        endpoint: ticket.value.endpoint,
        file,
        headers: ticketHeaders(ticket.value),
        metadata: { filetype: file.type || 'video/mp4', title: titleOf(file.name) },
        signal: controller.signal,
        onProgress: (sent, total) => setUpload({ kind: 'sending', name: file.name, sent, total }),
      });
      props.onChange(`${ticket.value.publicBaseUrl}/${ticket.value.videoId}/${props.video.file}`);
      setEncoding(true);
    } catch (reason: unknown) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error && reason.message !== '' ? reason.message : translate('cmsRemote.video.failed'));
      }
    } finally {
      abort.current = undefined;
      setUpload(IDLE);
    }
  };
  const choose = () => input.current?.click();
  const dropped = (files: FileList | undefined) => {
    const file = files?.[0];
    if (file !== undefined && file.type.startsWith('video/')) {
      void send(file);
    }
  };

  return (
    <div className="remote-cms-asset is-video">
      {error && <ErrorToast message={error} />}
      <input
        key={chooser}
        ref={input}
        type="file"
        accept="video/*"
        hidden
        onChange={(event) => {
          dropped(event.target.files ?? undefined);
          setChooser((count) => count + 1);
        }}
      />
      {busy ? (
        <UploadProgress upload={upload} onCancel={() => abort.current?.abort()} />
      ) : link === '' ? (
        <button
          type="button"
          className={`remote-cms-tile is-empty${dragging ? ' is-dropping' : ''}`}
          disabled={library === undefined}
          data-tooltip={library === undefined ? translate('cmsRemote.video.connectFirst') : undefined}
          onClick={choose}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            dropped(event.dataTransfer.files);
          }}
        >
          <UploadIcon size={16} />
          <span>{translate('cmsRemote.video.upload')}</span>
        </button>
      ) : (
        <div className="remote-cms-tile is-video">
          <video src={link} muted playsInline preload="metadata" controls />
          <div className="remote-cms-tile-actions">
            <button
              type="button"
              data-tooltip={translate('cmsRemote.asset.replace')}
              aria-label={translate('cmsRemote.asset.replace')}
              disabled={library === undefined}
              onClick={choose}
            >
              <UploadIcon size={12} />
            </button>
            <button
              type="button"
              className="is-remove"
              data-tooltip={translate('ui.remove')}
              aria-label={translate('ui.remove')}
              onClick={() => {
                setEncoding(false);
                props.onChange(undefined);
              }}
            >
              <TrashIcon size={12} />
            </button>
          </div>
        </div>
      )}
      {encoding && <p className="hint-text">{translate('cmsRemote.video.encoding')}</p>}
      {libraries !== undefined && libraries.length === 0 && <p className="hint-text">{translate('cmsRemote.video.connectFirst')}</p>}
      {libraries !== undefined && libraries.length > 1 && library !== undefined && (
        <Dropdown
          value={library.id}
          ariaLabel={translate('cmsRemote.video.library')}
          options={libraries.map((candidate) => ({ value: candidate.id, label: candidate.label }))}
          onChange={setChosen}
        />
      )}
      <input
        className="remote-cms-video-link"
        value={link}
        spellCheck={false}
        placeholder={translate('cmsRemote.video.linkPlaceholder')}
        aria-label={translate('cmsRemote.video.link')}
        disabled={busy}
        onChange={(event) => {
          setEncoding(false);
          props.onChange(event.target.value === '' ? undefined : event.target.value);
        }}
      />
    </div>
  );
}

function UploadProgress(props: { readonly upload: Upload; readonly onCancel: () => void }) {
  const translate = useTranslate();
  const { upload } = props;
  assert(upload.kind !== 'idle', 'Progress shows while an upload runs');
  const percent = upload.kind === 'sending' && upload.total > 0 ? Math.floor((upload.sent / upload.total) * 100) : 0;
  return (
    <div className="remote-cms-video-progress" role="status">
      <div className="remote-cms-video-progress-row">
        <span className="remote-cms-asset-name">{upload.name}</span>
        <span>{upload.kind === 'starting' ? translate('cmsRemote.video.starting') : `${percent}%`}</span>
        <button type="button" className="ghost" data-tooltip={translate('ui.cancel')} aria-label={translate('ui.cancel')} onClick={props.onCancel}>
          <CloseIcon size={12} />
        </button>
      </div>
      <progress max={100} value={percent} />
    </div>
  );
}

/** The project's Bunny Stream libraries; undefined while they load. */
function useVideoLibraries(projectPath: string): readonly Library[] | undefined {
  const [libraries, setLibraries] = useState<readonly Library[] | undefined>(undefined);
  useEffect(() => {
    let live = true;
    listMediaConnections(projectPath).then(
      (list) => {
        if (live) {
          setLibraries(list.connections.filter((connection): connection is Library => connection.kind === 'bunnyStream'));
        }
      },
      () => {
        if (live) {
          setLibraries([]);
        }
      },
    );
    return () => {
      live = false;
    };
  }, [projectPath]);
  return libraries;
}

/** The video's title in Bunny: the file's name without its extension. */
function titleOf(name: string): string {
  const dot = name.lastIndexOf('.');
  const title = (dot > 0 ? name.slice(0, dot) : name).trim();
  return title === '' ? 'Video' : title;
}
