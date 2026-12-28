// The React half of chip kinds: one hook a window calls on its root element
// with the data scope of the selection. It installs the icon stylesheet, keeps
// every chip under the root decorated (chipKindDecorator.ts), and shows the
// delayed tooltip that names a chip's kind when the pointer rests on it.
//
// The scope is built lazily, at the first chip that needs it, and rebuilt only
// when what it reads changes, so a window with no chips on screen never builds
// it and the first frame never waits for it: a chip shows the neutral icon in
// the same box until its kind is known.

import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { assert } from '../../../shared/core/assert';
import type { DataContext } from '../../editor/dataSuggest';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { tooltipAnchor, tooltipHost, useDelayedPlacement, type TooltipAnchor } from '../delayedTooltip';
import FittedTooltip from '../FittedTooltip';
import { useAssetEntries } from '../AssetField';
import { ImportedImageContext } from '../importedImage';
import { installChipIconStyles } from './chipIcons';
import { createChipPictures, type ChipPictures, type ChipPictureSite } from './chipPictures';
import { EMPTY_CHIP_SCOPE, resolveChipKind, type ChipScope } from './chipKind';
import { CHIP_SELECTOR, chipFactsOf, watchChips, type ChipResolver } from './chipKindDecorator';
import { chipKindName, chipKindWords } from './chipKindWords';
import { chipScopeOf } from './chipScope';

const ChipKindContext = createContext<ChipResolver | undefined>(undefined);

/** The resolver of the region a component is drawn in, for a chip that draws its own tooltip (DataChip). */
export function useChipResolver(): ChipResolver | undefined {
  return useContext(ChipKindContext);
}

export const ChipKindProvider = ChipKindContext.Provider;

// The parts of a data context the scope reads. A context is rebuilt on every render of the shell, so it is
// compared by these, one level deep, rather than by identity.
const SCOPE_FIELDS = [
  'frontmatter',
  'imports',
  'ancestorHeads',
  'propsSample',
  'propsInstance',
  'propsSchema',
  'collectionSamples',
  'collections',
  'projectCollections',
  'itemIndex',
  'selectedCopy',
  'selectedItems',
  'valueSamples',
  'importedValues',
  'projectSources',
] as const satisfies readonly (keyof DataContext)[];

function sameShallow(left: unknown, right: unknown): boolean {
  if (left === right) {
    return true;
  }
  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) {
    return false;
  }
  const leftEntries = Object.entries(left);
  if (leftEntries.length !== Object.keys(right).length) {
    return false;
  }
  return leftEntries.every(([key, value]) => Object.is(value, Reflect.get(right, key)));
}

function sameScopeInputs(left: DataContext | undefined, right: DataContext | undefined): boolean {
  if (left === undefined || right === undefined) {
    return left === right;
  }
  return SCOPE_FIELDS.every((field) => sameShallow(left[field], right[field]));
}

// The context as of the last change to what the scope reads: the same object until then.
function useSettledContext(context: DataContext | undefined): DataContext | undefined {
  const settled = useRef(context);
  if (!sameScopeInputs(settled.current, context)) {
    settled.current = context;
  }
  return settled.current;
}

/** A resolver for `context`, whose scope is built at its first use. */
export function useChipKindResolver(context: DataContext | undefined): ChipResolver {
  const translate = useTranslate();
  const settled = useSettledContext(context);
  return useMemo(() => {
    let scope: ChipScope | undefined;
    const scopeNow = (): ChipScope => {
      scope ??= settled === undefined ? EMPTY_CHIP_SCOPE : chipScopeOf(settled);
      return scope;
    };
    return {
      facts: (text, expected) => resolveChipKind(text, scopeNow(), expected),
      name: (kind) => chipKindName(kind, translate),
    };
  }, [settled, translate]);
}

interface ChipTip {
  readonly anchor: TooltipAnchor;
  readonly words: string;
}

/**
 * Keeps every chip under `root` decorated with `resolver`, and returns the
 * tooltip to draw. A chip that draws its own tooltip (`.data-chip`) is left to it.
 */
export function useChipKindRegion(root: HTMLElement | undefined, resolver: ChipResolver, pictures?: ChipPictures): ReactNode {
  const translate = useTranslate();
  const place = useMemo(
    () =>
      (chip: HTMLElement): ChipTip => {
        const facts = chipFactsOf(chip, resolver);
        const kind = chipKindWords(facts.value, translate);
        // A host that holds the value says what it is now ("Text · Build pages"), or why there is none.
        return { anchor: tooltipAnchor(chip.getBoundingClientRect()), words: facts.tip === undefined ? kind : `${kind} · ${facts.tip}` };
      },
    [resolver, translate],
  );
  const tip = useDelayedPlacement(place);
  const { show, hide } = tip;
  useEffect(() => {
    if (root === undefined) {
      return undefined;
    }
    installChipIconStyles(root.ownerDocument);
    const stop = watchChips(root, resolver, pictures?.observe);
    const chipAt = (event: MouseEvent): HTMLElement | undefined => {
      const target = event.target;
      const view = root.ownerDocument.defaultView;
      assert(view !== null, 'useChipKindRegion: the region is in a window');
      const chip = target instanceof view.Element ? (target.closest<HTMLElement>(CHIP_SELECTOR) ?? undefined) : undefined;
      return chip === undefined || chip.classList.contains('data-chip') ? undefined : chip;
    };
    const over = (event: MouseEvent): void => {
      const chip = chipAt(event);
      if (chip !== undefined) {
        show(chip);
      }
    };
    const out = (event: MouseEvent): void => {
      if (chipAt(event) !== undefined) {
        hide();
      }
    };
    root.addEventListener('mouseover', over);
    root.addEventListener('mouseout', out);
    root.addEventListener('mousedown', hide);
    return () => {
      stop();
      root.removeEventListener('mouseover', over);
      root.removeEventListener('mouseout', out);
      root.removeEventListener('mousedown', hide);
    };
  }, [root, resolver, pictures, show, hide]);
  return (
    tip.value !== undefined &&
    createPortal(
      <FittedTooltip role="tooltip" anchor={tip.value.anchor}>
        {tip.value.words}
      </FittedTooltip>,
      tooltipHost(undefined),
    )
  );
}

/**
 * Chip kinds for the whole window: every chip in the document's body (panels,
 * and the popups and menus portalled beside them) resolves in `context`, the
 * data scope of the current selection. One per window.
 */
export function ChipKindBody({
  context,
  site,
  children,
}: {
  readonly context: DataContext | undefined;
  /** The open project and file, so an image import's chip can show its picture; without it chips keep the icon. */
  readonly site?: Pick<ChipPictureSite, 'projectPath' | 'filePath'> | undefined;
  readonly children: ReactNode;
}) {
  const resolver = useChipKindResolver(context);
  // The project's files are read once a chip asks for a picture, never at start.
  const [wantsFiles, setWantsFiles] = useState(false);
  const files = useAssetEntries(wantsFiles ? site?.projectPath : undefined);
  const entries = files.length === 0 ? undefined : files;
  const now = useRef<ChipPictureSite>({ projectPath: undefined, filePath: undefined, entries: undefined });
  now.current = { projectPath: site?.projectPath, filePath: site?.filePath, entries };
  const pictures = useMemo(
    () =>
      createChipPictures(
        () => now.current,
        () => setWantsFiles(true),
      ),
    [],
  );
  useEffect(() => () => pictures.dispose(), [pictures]);
  useEffect(() => pictures.refresh(), [pictures, entries, site?.projectPath, site?.filePath]);
  const tip = useChipKindRegion(typeof document === 'undefined' ? undefined : document.body, resolver, pictures);
  const imageSite = useMemo(() => ({ projectPath: site?.projectPath, filePath: site?.filePath, entries: undefined }), [site?.projectPath, site?.filePath]);
  return (
    <ChipKindProvider value={resolver}>
      <ImportedImageContext.Provider value={imageSite}>{children}</ImportedImageContext.Provider>
      {tip}
    </ChipKindProvider>
  );
}
