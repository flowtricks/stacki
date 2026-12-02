// One family of font files nothing sets up yet ("Inter", 3 files): the "Aa" tile and the name drawn in the
// first file that can be drawn, the file names in a quiet mono line, a word per file drawn in that file's own
// face (Regular, Bold, Italic), and the person's sample text drawn in the font. "Set up" is a visible button:
// it opens "Add a font" with these files checked by the host's reader (weights and styles from each file's own
// tables), then Review changes and one undo step; when setup cannot happen the button is off and its tip says
// why. The `⋯` menu shows a file in the Files panel.
import { useRef } from 'react';
import { setupBlocker, type LooseGroup } from '../../../../shared/properties/fonts/looseFiles';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { FileIcon, FolderOpenIcon } from '../../../ui/Icons';
import MoreMenu from '../../../ui/MoreMenu';
import TipAnchor from '../../../ui/TipAnchor';
import type { CardContext } from '../card/cardContext';
import { SpecimenTile } from '../card/FontRowHead';
import { SampleLine } from '../card/PreviewSection';
import { previewStack } from '../fontFaces';
import { SAMPLE_MISSING_KEYS } from '../fontsText';
import { weightWord } from '../fontWords';
import { useFileSamples, type FileSampleState } from '../useFileSample';
import type { SampleState } from '../useFontSample';
import { setupBlockedText } from './otherText';

/** File names shown on the row before "+N". */
const NAMES_SHOWN = 2;
/** The sample line's size on a row: smaller than an opened card's. */
const ROW_SAMPLE_PX = 18;

function asSample(state: FileSampleState | undefined): SampleState {
  if (state === undefined || state.kind === 'skipped') {
    return { kind: 'missing', reason: 'unreadable' };
  }
  return state;
}

export function LooseGroupRow({ context, group }: { readonly context: CardContext; readonly group: LooseGroup }) {
  const translate = useTranslate();
  const row = useRef<HTMLDivElement>(null);
  const files = group.files.map((each) => each.file);
  const samples = useFileSamples(context.host, files, context.state.revision, row);
  const firstReady = samples.findIndex((sample) => sample.kind === 'ready');
  const head = samples[firstReady === -1 ? 0 : firstReady];
  const headSample = asSample(head);
  const stack = previewStack(headSample.kind === 'ready' ? headSample.family : undefined, 'sans-serif');
  const missingTip =
    head?.kind === 'skipped'
      ? translate('fonts.other.previewSkipped')
      : headSample.kind === 'missing'
        ? translate(SAMPLE_MISSING_KEYS[headSample.reason])
        : undefined;
  const blocked = setupBlockedText(translate, context.state, context.host.access, setupBlocker(group, context.state));
  const names = files.map((file) => file.split('/').at(-1) ?? file);
  const hiddenNames = names.length - NAMES_SHOWN;
  const openFile = context.host.openFile;
  return (
    <div ref={row} className="ui-row fonts-loose" data-loose={group.family} data-sample={headSample.kind}>
      <div className="fonts-loose-head">
        <SpecimenTile sample={headSample} stack={stack} missingTip={missingTip} />
        <span className="fonts-row-text">
          <span className="fonts-card-name" style={{ fontFamily: stack }}>
            {group.family}
          </span>
          <TipAnchor text={files.join('\n')} className="fonts-loose-files">
            <FileIcon size={12} />
            <span className="fonts-loose-names" data-file-names="">
              {names.slice(0, NAMES_SHOWN).join(', ')}
              {hiddenNames > 0 ? ` ${translate('fonts.card.plusMore', { count: hiddenNames })}` : ''}
            </span>
          </TipAnchor>
        </span>
        <TipAnchor text={blocked}>
          <button
            type="button"
            className="fonts-setup"
            disabled={blocked !== undefined}
            data-action="set-up"
            onClick={() => context.act({ kind: 'add', start: { mode: { kind: 'add' }, cssVariable: undefined, tag: 'add', search: undefined, files } })}
          >
            {translate('fonts.other.setUp')}
          </button>
        </TipAnchor>
        {openFile !== undefined && (
          <MoreMenu
            title={translate('fonts.other.more', { name: group.family })}
            className="fonts-more-menu"
            width={220}
            items={files.map((file) => ({
              label: translate('fonts.other.showInFiles', { file: file.split('/').at(-1) ?? file }),
              icon: <FolderOpenIcon size={12} />,
              onSelect: () => openFile(file, undefined),
            }))}
          />
        )}
      </div>
      {group.files.length > 1 && (
        <div className="fonts-loose-faces" data-faces="">
          {group.files.map((each, index) => {
            const sample = samples[index];
            const face = sample?.kind === 'ready' ? sample.family : undefined;
            const word = `${weightWord(translate, each.weight ?? 400)}${each.style === 'italic' ? ` ${translate('fonts.card.italic')}` : ''}`;
            return (
              <span
                key={each.file}
                className="fonts-loose-face"
                data-face-file={each.file}
                data-face-sample={sample?.kind ?? 'loading'}
                style={{ fontFamily: previewStack(face, 'sans-serif'), fontStyle: each.style }}
              >
                {word}
              </span>
            );
          })}
        </div>
      )}
      <div className="fonts-loose-sample" data-loose-sample="">
        <SampleLine context={context} stack={stack} size={ROW_SAMPLE_PX} />
      </div>
    </div>
  );
}
