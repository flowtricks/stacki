// The upload half of "Add a font": drop files or choose them, then check each face. Every file is checked by
// the host first (its contents, not its name); a refused one is a toast with the reason and the others carry
// on. Each row shows what the file says about itself and lets the person correct its weight or style.
import { useEffect, useRef, useState, type DragEvent } from 'react';
import type { FontInspection, FontsResult, FontStyle } from '../../../shared/properties/fonts/fontsContract';
import { FONT_LIMITS } from '../../../shared/properties/fonts/fontLimits';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import type { FontsHost } from '../../lib/fontsHost';
import Dropdown from '../../ui/Dropdown';
import { reportErrorToast } from '../../ui/errorNotices';
import { useGrowingSlice } from '../../ui/growingSlice';
import InfoHint from '../../ui/InfoHint';
import { TrashIcon, UploadIcon } from '../../ui/Icons';
import { Skeleton } from '../../ui/Skeleton';
import { SeoChip } from '../../ui/seo/SeoFrame';
import { weightChoices, withFiles, withoutFace, type AddDraft, type DraftFace } from './addFontModel';
import { FONT_ERROR_KEYS, REFUSAL_KEYS } from './fontsText';
import { useScrollBoxRef } from './useFontsScreen';

/** Files drawn first, and added per scroll step: every file added is listed. */
const FACES_BATCH = 40;

type Update = (change: (current: AddDraft) => AddDraft) => void;

function FaceRow({ face, update }: { readonly face: DraftFace; readonly update: Update }) {
  const translate = useTranslate();
  const { formatBytes } = useFormat();
  const set = (change: Pick<DraftFace, 'weight' | 'style'>): void =>
    update((current) => withFiles({ ...current, faces: current.faces.map((each) => (each.token === face.token ? { ...each, ...change } : each)) }, []));
  const weights = weightChoices(face).map((value) => ({
    value,
    label: value === face.range ? translate('fonts.face.range', { range: value.replace(' ', '–') }) : value,
  }));
  const styles = [
    { value: 'normal' as const, label: translate('fonts.face.normal') },
    { value: 'italic' as const, label: translate('fonts.face.italic') },
  ];
  const said = translate('fonts.face.fileSays', {
    family: face.fileFamily ?? translate('fonts.face.noName'),
    weight: face.range ?? String(face.fileWeight ?? 400),
    style: translate(face.fileStyle === 'italic' ? 'fonts.face.italic' : 'fonts.face.normal'),
  });
  return (
    <div className={face.skipped ? 'fonts-face fonts-face-skipped' : 'fonts-face'} data-face={face.name}>
      <div className="seo-row">
        <span className="seo-row-name">
          <span className="seo-row-text" data-tooltip={face.name}>
            {face.name}
          </span>
          <InfoHint text={face.license === undefined ? said : `${said} ${translate('fonts.face.license', { license: face.license })}`} />
        </span>
        <span className="seo-muted">{formatBytes(face.bytes)}</span>
        <button
          type="button"
          className="seo-icon-button"
          aria-label={translate('fonts.face.remove', { name: face.name })}
          data-tooltip={translate('fonts.face.remove', { name: face.name })}
          onClick={() => update((current) => withoutFace(current, face.token))}
        >
          <TrashIcon size={13} />
        </button>
      </div>
      <div className="fonts-face-fields">
        <Dropdown<string>
          ariaLabel={translate('fonts.face.weight')}
          value={face.weight}
          options={weights}
          onChange={(weight) => set({ weight, style: face.style })}
        />
        <Dropdown<FontStyle>
          ariaLabel={translate('fonts.face.style')}
          value={face.style}
          options={styles}
          onChange={(style) => set({ weight: face.weight, style })}
        />
      </div>
      <div className="seo-chips">
        {face.existing !== undefined && (
          <SeoChip label={translate('fonts.face.existing')} help={translate('fonts.face.existingHelp', { file: face.existing })} />
        )}
        {face.skipped && <SeoChip label={translate('fonts.face.skipped')} help={translate('fonts.face.skippedHelp')} />}
        {face.format !== 'woff2' && !face.skipped && <SeoChip label={translate('fonts.face.notWoff2')} help={translate('fonts.face.notWoff2Help')} />}
        {face.bytes > FONT_LIMITS.fileBytesSlow && <SeoChip tone="warn" label={translate('fonts.face.large')} help={translate('fonts.face.largeHelp')} />}
      </div>
    </div>
  );
}

export function UploadFaces({
  host,
  draft,
  update,
  files,
}: {
  readonly host: FontsHost;
  readonly draft: AddDraft;
  readonly update: Update;
  /** Font files already in the project to check first (a "not set up" row's Set up), project-relative. */
  readonly files: readonly string[];
}) {
  const translate = useTranslate();
  const [checking, setChecking] = useState(0);
  const [over, setOver] = useState(false);
  const asked = useRef(false);
  const slice = useGrowingSlice('upload', draft.faces.length, FACES_BATCH);
  const listRef = useScrollBoxRef(slice.rootRef);

  const take = async (ask: () => Promise<FontsResult<FontInspection>>): Promise<void> => {
    setChecking((value) => value + 1);
    try {
      const result = await ask();
      if (!result.ok) {
        reportErrorToast(translate(FONT_ERROR_KEYS[result.error.code]));
        return;
      }
      for (const file of result.value.files) {
        if (file.kind === 'refused') {
          reportErrorToast(translate(REFUSAL_KEYS[file.reason], { name: file.name }));
        }
      }
      update((current) => withFiles(current, result.value.files));
    } catch (failure: unknown) {
      console.warn('Checking font files failed.', failure);
      reportErrorToast(translate('fonts.error.unreadable'));
    } finally {
      setChecking((value) => value - 1);
    }
  };

  // The project's own files are checked once, as the window opens, through the same reader as a drop.
  useEffect(() => {
    if (asked.current || files.length === 0) {
      return;
    }
    asked.current = true;
    void take(() => host.inspect({ paths: [], projectFiles: files }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per window: `take` is remade each draw.
  }, [files, host]);

  const drop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    setOver(false);
    const paths = [...event.dataTransfer.files].map(host.pathOf).filter((each): each is string => each !== undefined && each.length > 0);
    if (paths.length > 0) {
      void take(() => host.inspect({ paths, projectFiles: [] }));
    }
  };

  return (
    <div className="fonts-upload" ref={listRef}>
      <div
        className={over ? 'fonts-drop fonts-drop-over' : 'fonts-drop'}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
      >
        <UploadIcon size={16} />
        <span>{translate('fonts.addDialog.drop')}</span>
        <button type="button" onClick={() => void take(host.choose)}>
          {translate('fonts.addDialog.choose')}
        </button>
        <span className="seo-muted fonts-drop-formats">
          {translate('fonts.addDialog.formats')}
          <InfoHint text={translate('fonts.addDialog.licenseHelp')} />
        </span>
      </div>
      {draft.faces.slice(0, slice.shown).map((face) => (
        <FaceRow key={face.token} face={face} update={update} />
      ))}
      {slice.more && <div ref={slice.sentinelRef} aria-hidden="true" />}
      {checking > 0 && (
        <div className="fonts-face">
          <Skeleton width="60%" height="14px" />
          <Skeleton width="100%" height="26px" />
        </div>
      )}
    </div>
  );
}
