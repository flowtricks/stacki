// The view menu, as Airtable's view list: the collection's saved views to switch between, each with Rename,
// Duplicate and Delete, and a box at the end that adds a view by name. Delete asks first with the app's own dialog.
// A view is the team's (it lives in the project file); which one is open is each person's own.
import { useState } from 'react';
import { CMS_VIEWS_LIMITS, type CmsView } from '../../../../../shared/properties/cmsViews';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import { confirmDialog } from '../../../../ui/ConfirmDialog';
import { CheckIcon, CopyIcon, PencilIcon, PlusIcon, TrashIcon } from '../../../../ui/Icons';
import type { TableViewState } from './useTableView';

export function ViewSwitcher(props: { readonly state: TableViewState; readonly onDone: () => void }) {
  const translate = useTranslate();
  const { state } = props;
  const [renaming, setRenaming] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const full = state.views.length >= CMS_VIEWS_LIMITS.viewsMax;
  const nextName = (base: string) => uniqueName(base, state.views);
  return (
    <div className="cms-grid-panel-body is-views">
      <div className="cms-grid-panel-heading">{translate('cmsGrid.view.title')}</div>
      <div className="cms-grid-views" role="list">
        {state.views.map((view) => (
          <div key={view.id} role="listitem" className={`cms-grid-view-row${view.id === state.view.id ? ' is-current' : ''}`}>
            {renaming === view.id ? (
              <NameInput
                initial={view.name}
                label={translate('cmsGrid.view.rename')}
                onDone={(next) => {
                  setRenaming(undefined);
                  if (next !== undefined && next !== view.name) {
                    state.rename(view.id, next);
                  }
                }}
              />
            ) : (
              <button
                type="button"
                className="ghost cms-grid-view-choose"
                aria-current={view.id === state.view.id}
                onClick={() => {
                  state.select(view.id);
                  props.onDone();
                }}
              >
                <span className="cms-grid-view-name">{view.name}</span>
                {view.id === state.view.id && <CheckIcon size={12} />}
              </button>
            )}
            <span className="cms-grid-panel-actions">
              <button
                type="button"
                className="ghost cms-grid-icon-button"
                data-tooltip={translate('cmsGrid.view.rename')}
                aria-label={translate('cmsGrid.view.renameNamed', { name: view.name })}
                onClick={() => setRenaming(view.id)}
              >
                <PencilIcon size={12} />
              </button>
              <button
                type="button"
                className="ghost cms-grid-icon-button"
                disabled={full}
                data-tooltip={translate('cmsGrid.view.duplicate')}
                aria-label={translate('cmsGrid.view.duplicateNamed', { name: view.name })}
                onClick={() => state.duplicate(view.id, nextName(translate('cmsGrid.view.copyName', { name: view.name })))}
              >
                <CopyIcon size={12} />
              </button>
              <button
                type="button"
                className="ghost cms-grid-icon-button"
                disabled={state.views.length <= 1}
                data-tooltip={translate('cmsGrid.view.delete')}
                aria-label={translate('cmsGrid.view.deleteNamed', { name: view.name })}
                onClick={() =>
                  void confirmDialog({
                    title: translate('cmsGrid.view.deleteTitle', { name: view.name }),
                    body: translate('cmsGrid.view.deleteBody'),
                    confirmLabel: translate('cmsGrid.view.delete'),
                    danger: true,
                  }).then((answer) => {
                    if (answer === true) {
                      state.remove(view.id);
                    }
                  })
                }
              >
                <TrashIcon size={12} />
              </button>
            </span>
          </div>
        ))}
      </div>
      <form
        className="cms-grid-view-add"
        onSubmit={(event) => {
          event.preventDefault();
          const trimmed = name.trim();
          if (trimmed !== '' && !full) {
            state.add(nextName(trimmed));
            setName('');
            props.onDone();
          }
        }}
      >
        <PlusIcon size={12} />
        <input
          value={name}
          maxLength={CMS_VIEWS_LIMITS.nameCharsMax}
          disabled={full}
          placeholder={translate('cmsGrid.view.addPlaceholder')}
          aria-label={translate('cmsGrid.view.add')}
          data-tooltip={full ? translate('cmsGrid.view.tooMany', { count: CMS_VIEWS_LIMITS.viewsMax }) : undefined}
          onChange={(event) => setName(event.target.value)}
        />
      </form>
    </div>
  );
}

function NameInput(props: { readonly initial: string; readonly label: string; readonly onDone: (name: string | undefined) => void }) {
  const [text, setText] = useState(props.initial);
  const finish = (name: string | undefined) => props.onDone(name === undefined || name.trim() === '' ? undefined : name.trim());
  return (
    <input
      className="cms-grid-view-rename"
      // The person asked to rename: the box takes the keyboard at once, as a rename in a list does.
      autoFocus={true}
      value={text}
      maxLength={CMS_VIEWS_LIMITS.nameCharsMax}
      aria-label={props.label}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => finish(text)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          finish(text);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          finish(undefined);
        }
      }}
    />
  );
}

/** `base`, or `base 2`, `base 3` … when a view already has the name. Bounded by the views' count. */
export function uniqueName(base: string, views: readonly CmsView[]): string {
  const names = new Set(views.map((view) => view.name));
  const trimmed = base.slice(0, CMS_VIEWS_LIMITS.nameCharsMax - 4);
  if (!names.has(trimmed)) {
    return trimmed;
  }
  for (let number = 2; number <= views.length + 1; number++) {
    const candidate = `${trimmed} ${number}`;
    if (!names.has(candidate)) {
      return candidate;
    }
  }
  return `${trimmed} ${views.length + 2}`;
}
