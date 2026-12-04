// A Markdown body's images in the rich text editor: the toolbar's Image button,
// and the bubble over a pressed image that edits its alt text, replaces it or
// takes it out. A file comes from the project's own asset picker (assetPick.ts),
// which is also where one is uploaded, so there is one way in for a file. Only
// what the person changes is written; the rest of the image keeps its bytes
// (markdownWrite.ts).
import { useState, type MutableRefObject } from 'react';
import { assert } from '../../shared/core/assert';
import type { Result } from '../../shared/core/result';
import { selectRichMedia } from '../../shared/page/richBlockDom';
import type { MessageKey } from '../lib/i18n/localeContext';
import { useTranslate } from '../lib/i18n/useTranslate';
import { chooseAsset, type AssetAltPick } from './assetPick';
import { reportActionToast } from './errorNotices';
import { ReplaceIcon, TrashIcon, CheckIcon } from './Icons';
import { inCode, insertBlock } from './richTextCommands';
import {
  RICH_IMAGE_LIMITS,
  imageAltText,
  imageMarkup,
  markdownImageAddress,
  markdownImageURL,
  showImage,
  writtenImageAddress,
  type ImageRefusal,
  type ResolveImage,
} from './richTextImages';

/** What a body's field needs to hold images: where its entry is, and how an address is shown. */
export interface RichImages {
  /** The folder of the entry's file, which relative addresses start from. */
  readonly folder: string;
  readonly resolve: ResolveImage;
  /** The project file an address names, where the picker opens; empty when it names none. */
  readonly relOf: (address: string) => string;
}

/** Where the bubble sits, in the field's own coordinates. */
interface ImagePlace {
  readonly top: number;
  readonly left: number;
}

export interface ImageBubble {
  readonly element: HTMLImageElement;
  readonly alt: string;
  readonly place: ImagePlace;
}

interface ImageEditor {
  readonly host: MutableRefObject<HTMLDivElement | undefined>;
  readonly saved: MutableRefObject<Range | undefined>;
  readonly emit: () => void;
  readonly restore: () => HTMLDivElement | undefined;
}

const REFUSALS = {
  outside: 'ui.htmlImage.outside',
  type: 'ui.htmlImage.type',
  address: 'ui.htmlImage.address',
} as const satisfies Record<ImageRefusal, MessageKey>;

// The bubble opens inside the image's top corner, where it is in view however tall the image is, clear of the toolbar.
const BUBBLE_INSET_PX = 8;
const BUBBLE_TOP_MIN_PX = 44;
const BUBBLE_WIDTH_PX = 360;

function bubbleFor(element: HTMLImageElement): ImageBubble {
  const field = element.closest('.html-field') ?? element;
  const box = field.getBoundingClientRect();
  const rect = element.getBoundingClientRect();
  const left = Math.min(Math.max(rect.left - box.left + BUBBLE_INSET_PX, BUBBLE_INSET_PX), Math.max(box.width - BUBBLE_WIDTH_PX, BUBBLE_INSET_PX));
  const top = Math.max(rect.top - box.top + BUBBLE_INSET_PX, BUBBLE_TOP_MIN_PX);
  return { element, alt: element.getAttribute('alt') ?? '', place: { top, left } };
}

/** One picked file or URL, checked before anything is written, with the alt text an app's picker may give. */
interface Picked {
  readonly address: string;
  readonly alt: string | undefined;
}

export function useHtmlImages(editor: ImageEditor, images: RichImages | undefined) {
  const translate = useTranslate();
  const [bubble, setBubble] = useState<ImageBubble>();

  const choose = (current: string, onPicked: (picked: Picked) => void): void => {
    assert(images !== undefined, 'An image is chosen only where the field holds images');
    const take = (checked: Result<string, ImageRefusal>, alt: string | undefined): void => {
      if (checked.ok) {
        onPicked({ address: checked.value, alt });
      } else {
        reportActionToast(translate(REFUSALS[checked.error]), 'error', []);
      }
    };
    const pickFile = (rel: string, alt?: string): void => take(markdownImageAddress(rel, images.folder), alt);
    const pickURL = (url: string, alt?: string): void => take(markdownImageURL(url), alt);
    void chooseAsset(
      {
        mediaKind: 'image',
        current,
        // In a pop-up, so the entry stays open while its image is chosen.
        presentation: 'overlay',
        onPick: (rel) => pickFile(rel),
        onPickURL: (url) => pickURL(url),
        onPickWithAlt: (pick: AssetAltPick, alt: string) => (pick.kind === 'url' ? pickURL(pick.url, alt) : pickFile(pick.rel, alt)),
      },
      { bypass: false, target: undefined },
    );
  };

  const insert = (): void => {
    if (editor.host.current === undefined) {
      return;
    }
    choose('', ({ address, alt }) => {
      assert(images !== undefined, 'An image is placed only where the field holds images');
      const had = editor.saved.current !== undefined;
      const element = editor.restore();
      if (element === undefined) {
        return;
      }
      if (element.ownerDocument.activeElement !== element) {
        // The text could not take focus back (something modal still holds it), so the browser's command would place
        // the image nowhere: say so rather than doing nothing.
        reportActionToast(translate('ui.htmlImage.unplaced'), 'error', []);
        return;
      }
      if (!had) {
        // A field never clicked into takes the image at its end, not ahead of its first word.
        const selection = element.ownerDocument.getSelection();
        selection?.selectAllChildren(element);
        selection?.collapseToEnd();
      }
      const before = new Set(element.querySelectorAll('img'));
      const markup = imageMarkup({ address, alt: alt ?? '' }, images.resolve, element.ownerDocument);
      if (inCode(element)) {
        // Code holds text alone: the image goes beside the block, in a paragraph of its own.
        const paragraph = element.ownerDocument.createElement('p');
        paragraph.innerHTML = markup;
        insertBlock(element, paragraph);
      } else {
        element.ownerDocument.execCommand('insertHTML', false, markup);
      }
      const added = [...element.querySelectorAll('img')].find((image) => !before.has(image));
      if (added === undefined) {
        reportActionToast(translate('ui.htmlImage.unplaced'), 'error', []);
        return;
      }
      assert(element.contains(added), 'The placed image is in the text');
      editor.emit();
      // Open on the new image, whose alt text is still to be written.
      setBubble(bubbleFor(added));
    });
  };

  const replace = (target: ImageBubble): void => {
    assert(images !== undefined, 'An image is replaced only where the field holds images');
    choose(images.relOf(writtenImageAddress(target.element)), ({ address, alt }) => {
      const { element } = target;
      if (editor.host.current?.contains(element) !== true) {
        return;
      }
      element.removeAttribute('data-stacki-src');
      element.setAttribute('src', address);
      if (alt !== undefined) {
        element.setAttribute('alt', imageAltText(alt));
      }
      showImage(element, images.resolve);
      editor.emit();
      setBubble(bubbleFor(element));
    });
  };

  const setAlt = (target: ImageBubble, typed: string): void => {
    const alt = imageAltText(typed);
    if (editor.host.current?.contains(target.element) === true) {
      target.element.setAttribute('alt', alt);
      editor.emit();
      setBubble({ ...target, alt });
    }
  };

  const remove = (target: ImageBubble): void => {
    setBubble(undefined);
    const element = editor.host.current;
    if (element === undefined || !element.contains(target.element)) {
      return;
    }
    element.focus();
    selectRichMedia(target.element);
    // The browser's own delete, so ⌘Z brings the image back.
    element.ownerDocument.execCommand('delete');
    if (element.contains(target.element)) {
      target.element.remove();
    }
    editor.emit();
  };

  /** A press in the text: on an image it opens the bubble, anywhere else it closes it. */
  const press = (target: EventTarget): void => {
    if (images !== undefined && target instanceof HTMLImageElement) {
      selectRichMedia(target);
      setBubble(bubbleFor(target));
    } else {
      setBubble(undefined);
    }
  };

  // An image an outside change or an undo took away has no bubble left to show.
  const open = bubble !== undefined && editor.host.current?.contains(bubble.element) === true ? bubble : undefined;
  return { bubble: open, insert, replace, setAlt, remove, press, close: () => setBubble(undefined) };
}

export function HtmlImageBubble(props: {
  readonly bubble: ImageBubble;
  readonly onAlt: (alt: string) => void;
  readonly onReplace: () => void;
  readonly onRemove: () => void;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const { bubble } = props;
  return (
    <form
      className="html-link-bubble html-image-bubble"
      style={{ top: bubble.place.top, left: bubble.place.left }}
      onSubmit={(event) => {
        event.preventDefault();
        props.onClose();
      }}
    >
      <input
        aria-label={translate('ui.htmlImage.alt')}
        placeholder={translate('ui.htmlImage.altPlaceholder')}
        data-tooltip={translate('ui.htmlImage.alt')}
        value={bubble.alt}
        maxLength={RICH_IMAGE_LIMITS.altCharsMax}
        onChange={(event) => props.onAlt(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            props.onClose();
          }
        }}
      />
      <button type="submit" className="html-tool" data-tooltip={translate('ui.close')} aria-label={translate('ui.close')}>
        <CheckIcon size={13} />
      </button>
      <button
        type="button"
        className="html-tool"
        data-tooltip={translate('ui.htmlImage.replace')}
        aria-label={translate('ui.htmlImage.replace')}
        onClick={props.onReplace}
      >
        <ReplaceIcon size={13} />
      </button>
      <button
        type="button"
        className="html-tool"
        data-tooltip={translate('ui.htmlImage.remove')}
        aria-label={translate('ui.htmlImage.remove')}
        onClick={props.onRemove}
      >
        <TrashIcon size={13} />
      </button>
    </form>
  );
}
