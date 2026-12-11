// The picker a switch or an add opens beside its row: a search field over a list of components or files, each with
// its icon, picked with a click or with the arrow keys and Enter. One component for both, a popover of the app's
// own popup, so it looks and dismisses like every other menu. A long list draws a batch of rows and more as it is
// scrolled (growingSlice.ts); the search and the arrow keys run over every choice.
import type { RefCallback } from 'react';
import { useGrowingSlice } from '../../../ui/growingSlice';
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import Popup from '../../../ui/Popup';
import { popupBox } from '../../../ui/Dropdown';
import { SearchField } from '../../../ui/SearchField';
import { SkeletonRows } from '../../../ui/Skeleton';
import { useTranslate } from '../../../lib/i18n/useTranslate';

/** Rows drawn at first, and added each time the list nears its end. */
export const CHOICES_BATCH = 200;

export interface Choice {
  readonly key: string;
  readonly label: string;
  readonly detail: string;
  readonly icon: ReactNode;
}

export interface ChoicePickerProps {
  readonly anchor: HTMLElement;
  readonly label: string;
  /** Every choice, or a search that answers them (files): undefined while the first answer is on its way. */
  readonly choices: (query: string) => readonly Choice[] | Promise<readonly Choice[]>;
  readonly onPick: (choice: Choice) => void;
  readonly onClose: () => void;
}

export default function ChoicePicker(props: ChoicePickerProps) {
  const translate = useTranslate();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const found = useChoices(props.choices, query);
  const slice = useGrowingSlice(query, found?.length ?? 0, CHOICES_BATCH);
  const { rootRef, sentinelRef, reveal } = slice;
  // The sentinel is a child of the list that scrolls, so it names its own scroll box.
  const attachSentinel = useCallback<RefCallback<HTMLDivElement>>(
    (element) => {
      if (element?.parentElement) {
        rootRef(element.parentElement);
      }
      sentinelRef(element);
    },
    [rootRef, sentinelRef],
  );
  useEffect(() => reveal(active + 1), [reveal, active]);
  const pick = (choice: Choice | undefined): void => {
    if (choice !== undefined) {
      props.onPick(choice);
      props.onClose();
    }
  };
  return (
    <Popup
      mode="popover"
      anchor={props.anchor}
      role="dialog"
      label={props.label}
      className="fm-picker"
      style={pickerBox(props.anchor)}
      onClose={props.onClose}
      onKeyDown={(event) => {
        if (found === undefined) {
          return;
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const step = event.key === 'ArrowDown' ? 1 : -1;
          setActive((current) => Math.max(0, Math.min(found.length - 1, current + step)));
        } else if (event.key === 'Enter') {
          event.preventDefault();
          pick(found[active]);
        }
      }}
    >
      <SearchField
        label={props.label}
        value={query}
        onChange={(value) => {
          setQuery(value);
          setActive(0);
        }}
      />
      <div className="fm-picker-list" role="listbox" aria-label={props.label}>
        {found === undefined ? (
          <SkeletonRows count={6} />
        ) : found.length === 0 ? (
          <div className="fm-picker-empty">{translate('frontmatter.picker.empty')}</div>
        ) : (
          found.slice(0, slice.shown).map((choice, index) => (
            <button
              key={choice.key}
              type="button"
              role="option"
              aria-selected={index === active}
              className={`fm-picker-row ${index === active ? 'is-active' : ''}`}
              onMouseEnter={() => setActive(index)}
              onClick={() => pick(choice)}
            >
              <span className="fm-picker-icon" aria-hidden="true">
                {choice.icon}
              </span>
              <span className="fm-picker-label">{choice.label}</span>
              <span className="fm-picker-detail">{choice.detail}</span>
            </button>
          ))
        )}
        {slice.more && <div ref={attachSentinel} aria-hidden="true" />}
      </div>
    </Popup>
  );
}

/** The picker's width (frontmatterManager.css) and the height it wants for a screenful of rows. */
const PICKER_WIDTH_PX = 300;
const PICKER_HEIGHT_PX = 380;
const EDGE_PX = 8;

// Under the row (or over it when there is more room above), its end edge on the row's, inside the window.
function pickerBox(anchor: HTMLElement): CSSProperties {
  const rectangle = anchor.getBoundingClientRect();
  const vertical = popupBox(rectangle, PICKER_HEIGHT_PX, window.innerHeight);
  const left = Math.max(EDGE_PX, Math.min(rectangle.right - PICKER_WIDTH_PX, window.innerWidth - PICKER_WIDTH_PX - EDGE_PX));
  return { position: 'fixed', left, top: vertical.top, bottom: vertical.bottom, maxHeight: vertical.maxHeight };
}

// A static list answers at once; a search answers when it answers, and an answer to an older query is dropped.
function useChoices(source: ChoicePickerProps['choices'], query: string): readonly Choice[] | undefined {
  const [found, setFound] = useState<{ readonly query: string; readonly choices: readonly Choice[] } | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const answer = source(query);
    if (Array.isArray(answer)) {
      setFound({ query, choices: answer });
      return undefined;
    }
    void Promise.resolve(answer).then((choices) => {
      if (live) {
        setFound({ query, choices });
      }
    });
    return () => {
      live = false;
    };
  }, [source, query]);
  return found?.choices;
}
