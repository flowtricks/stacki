// The rows' Hide from sitemap and Show in sitemap actions, worked out once for the list: what each one writes (in
// its tip, in plain words, with where it writes and that robots.txt is left alone) or why it cannot be done here. A
// change to the site's code (astro.config, or a list the site keeps in its code) opens "Review changes" with every
// file it writes before anything is saved; a change to Stacki's settings file is written at once. Either way it is
// one undo step, drawn at once (the list and its counts answer the click) and corrected by the host's answer.
import { useState, type ReactNode } from 'react';
import { assert } from '../../../shared/core/assert';
import { previewOf } from '../../../shared/properties/siteSettings/changePreview';
import type { IntegrationView, SeoPlanned, SitemapState } from '../../../shared/properties/seo/seoContract';
import type { SitemapEdit } from '../../../shared/properties/seo/sitemap/sitemapEdits';
import type { MessageKey, Translator } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { reportErrorToast } from '../../ui/errorNotices';
import Popup from '../../ui/Popup';
import { ChangeReview } from '../../ui/settingsSource/ChangeReview';
import { SEO_ERROR_KEYS } from '../../ui/seo/seoText';
import { confirmLeavingOut, sendSitemap, type SitemapContext } from './sitemapChanges';
import { hideChoice, viewAfter, type HideBlock, type HideChoice, type HideMode, type HideTarget } from './sitemapHiding';
import { folderState, type PageItem, type RuleChange } from './sitemapTree';

/** One row's action: what it does, its tip, and whether it can be done here. */
export interface RowHideAction {
  readonly mode: HideMode;
  readonly label: string;
  readonly tip: string;
  readonly enabled: boolean;
  readonly run: () => void;
}

export type HideTool = (target: HideTarget, mode?: HideMode) => RowHideAction;

const BLOCK_KEYS: Readonly<Record<HideBlock, MessageKey>> = {
  code: 'seo.sitemap.block.code',
  'inside-hidden': 'seo.sitemap.block.insideHidden',
  'list-pages-only': 'seo.sitemap.block.listPagesOnly',
  'group-shared': 'seo.sitemap.block.groupShared',
  'group-root': 'seo.sitemap.block.groupRoot',
  'entry-unwritable': 'seo.sitemap.block.entryUnwritable',
  'not-allowed': 'seo.sitemap.block.notAllowed',
};

/** Whether a row is hidden now, so its action shows it again. */
export function modeOf(target: HideTarget): HideMode {
  switch (target.kind) {
    case 'page':
      return target.page.listed === 'out' ? 'show' : 'hide';
    case 'folder':
      return folderState(target.row.pages) === 'out' ? 'show' : 'hide';
    case 'group':
      return target.item.listed === 'out' ? 'show' : 'hide';
    default: {
      const exhaustive: never = target;
      return exhaustive;
    }
  }
}

function targetPath(target: HideTarget): string {
  switch (target.kind) {
    case 'page':
      return target.page.path;
    case 'folder':
      return `${target.row.path}/`;
    case 'group':
      return target.item.route?.label ?? target.item.path;
    default: {
      const exhaustive: never = target;
      return exhaustive;
    }
  }
}

// What the change writes, in the tip: the rule or entry, and the file.
function changeTip(
  translate: Translator,
  view: Pick<IntegrationView, 'exclude' | 'hiding'>,
  input: { readonly change: RuleChange; readonly mode: HideMode },
): string {
  const { change, mode } = input;
  const file = view.hiding.file ?? '';
  const name = view.hiding.list ?? '';
  const parts: string[] = [];
  if (view.exclude === 'connectable') {
    parts.push(translate('seo.sitemap.hideTip.connect', { file }));
  } else if (view.exclude === 'list') {
    parts.push(
      mode === 'hide'
        ? translate('seo.sitemap.hideTip.list', { path: change.add.join(', '), name, file })
        : translate('seo.sitemap.showTip.list', { path: change.remove.join(', '), name, file }),
    );
    if (mode === 'hide' && view.hiding.readers.length > 0) {
      parts.push(translate('seo.sitemap.hideTip.readers', { files: view.hiding.readers.join(', ') }));
    }
  } else {
    parts.push(
      mode === 'hide'
        ? translate('seo.sitemap.hideTip.settings', { rule: change.add.join(', '), file })
        : translate('seo.sitemap.showTip.settings', { rule: change.remove.join(', '), file }),
    );
  }
  if (mode === 'hide') {
    parts.push(translate('seo.sitemap.hideTip.robots'));
  }
  return parts.join(' ');
}

/** The tip of an action: what it writes, or why it cannot be done here. */
export function hideTip(
  translate: Translator,
  view: Pick<IntegrationView, 'exclude' | 'hiding'>,
  input: { readonly choice: HideChoice; readonly mode: HideMode; readonly path: string },
): string {
  const { choice } = input;
  if (choice.kind === 'change') {
    return changeTip(translate, view, { change: choice.change, mode: input.mode });
  }
  const tip = translate(BLOCK_KEYS[choice.reason], { name: view.hiding.list ?? '', file: view.hiding.file ?? '', folder: input.path });
  assert(tip.length > 0, 'A refusal says why');
  return tip;
}

interface Review {
  readonly files: readonly SeoPlanned[];
  readonly edit: SitemapEdit;
  readonly shown: ((state: SitemapState) => SitemapState) | undefined;
  readonly saving: boolean;
}

function ReviewDialog({ review, onCancel, onSave }: { readonly review: Review; readonly onCancel: () => void; readonly onSave: () => Promise<boolean> }) {
  const translate = useTranslate();
  const title = translate('seo.sitemap.review.title');
  return (
    <Popup className="modal sitemap-review-dialog" role="dialog" label={title} onClose={onCancel}>
      {({ close }) => (
        <>
          <div className="modal-header">{title}</div>
          <div className="modal-body sitemap-review-body" data-sitemap-review={review.files.map((file) => file.file).join(' ')}>
            <ChangeReview changes={review.files.map((file) => previewOf(file.file, file.before === '' ? undefined : file.before, file.after))} />
          </div>
          <div className="modal-footer">
            <button type="button" onClick={close} disabled={review.saving}>
              {translate('seo.cancel')}
            </button>
            <button
              type="button"
              className="primary"
              disabled={review.saving}
              data-sitemap-review-save
              onClick={() =>
                void onSave().then((written) => {
                  if (written) {
                    close();
                  }
                })
              }
            >
              {translate('seo.sitemap.review.save')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}

/** Sends a change, reviewed first when it writes code; one step either way. */
export function useReviewedSend(context: SitemapContext): {
  readonly send: (edit: SitemapEdit, options: { readonly review: boolean; readonly shown?: (state: SitemapState) => SitemapState }) => Promise<void>;
  readonly dialog: ReactNode;
} {
  const translate = useTranslate();
  const [review, setReview] = useState<Review | undefined>(undefined);
  const send = async (edit: SitemapEdit, options: { readonly review: boolean; readonly shown?: (state: SitemapState) => SitemapState }): Promise<void> => {
    if (!options.review) {
      await sendSitemap(context, edit, options.shown);
      return;
    }
    const { host, editor, state } = context;
    const planned = await host.change({ target: 'sitemap', revision: state.revision, file: editor.file, dryRun: true, edit });
    if (!planned.ok) {
      reportErrorToast(translate(SEO_ERROR_KEYS[planned.error.code]));
      editor.reload();
      return;
    }
    const first = planned.value.planned;
    if (first === undefined) {
      editor.reload();
      return;
    }
    setReview({ files: [first, ...(planned.value.plannedMore ?? [])], edit, shown: options.shown, saving: false });
  };
  const dialog =
    review === undefined ? undefined : (
      <ReviewDialog
        review={review}
        onCancel={() => setReview(undefined)}
        onSave={async () => {
          setReview({ ...review, saving: true });
          const written = await sendSitemap(context, review.edit, review.shown);
          setReview(written ? undefined : { ...review, saving: false });
          return written;
        }}
      />
    );
  return { send, dialog };
}

function shownAfter(change: RuleChange): (state: SitemapState) => SitemapState {
  return (state) => (state.view.kind === 'integration' ? { ...state, view: viewAfter(state.view, change) } : state);
}

/**
 * The rows' hide tool for a generated sitemap's list; undefined where the person may not change files. A sitemap
 * made by code gets a tool too, its actions off with the reason in their tips.
 */
export function useSitemapHiding(
  context: SitemapContext,
  input: { readonly view: IntegrationView | undefined; readonly items: readonly PageItem[] },
): { readonly tool: HideTool | undefined; readonly dialog: ReactNode } {
  const translate = useTranslate();
  const reviewed = useReviewedSend(context);
  const { host, state } = context;
  if (!host.write) {
    return { tool: undefined, dialog: undefined };
  }
  const view: Pick<IntegrationView, 'exclude' | 'rules' | 'hiding'> = input.view ?? {
    exclude: 'custom',
    rules: [],
    hiding: { file: undefined, list: undefined, readers: [] },
  };
  const tool: HideTool = (target, wanted) => {
    const mode = wanted ?? modeOf(target);
    const choice = hideChoice(view, target, { mode, items: input.items, canCode: host.code });
    const label = translate(mode === 'hide' ? 'seo.sitemap.hide' : 'seo.sitemap.show');
    const tip = hideTip(translate, { exclude: view.exclude, hiding: view.hiding }, { choice, mode, path: targetPath(target) });
    const run = async (): Promise<void> => {
      if (choice.kind !== 'change') {
        return;
      }
      if (!(await confirmLeavingOut(translate, { base: state.base, items: input.items }, choice.leaving))) {
        return;
      }
      await reviewed.send({ op: 'rules', add: choice.change.add, remove: choice.change.remove }, { review: choice.review, shown: shownAfter(choice.change) });
    };
    return { mode, label, tip, enabled: choice.kind === 'change', run: () => void run() };
  };
  return { tool, dialog: reviewed.dialog };
}
