// A search field with its glass (searchField.css). The Apps panel's searches use
// it, and so does the app UI kit's `<stacki-search>`
// (src/features/apps/uiKit/kitElements.tsx), so an app's search is this one.
// A caller that passes `clearLabel` also gets the panel search's clear button inside the field while it holds
// text, and Escape empties it (PanelSearch.tsx behaves the same), for the person working with the pointer.
import { CloseIcon, SearchIcon } from './Icons';
import './searchField.css';

export function SearchField({
  label,
  value,
  placeholder,
  className,
  clearLabel,
  suggests,
  onChange,
}: {
  /** The accessible name, and the placeholder unless one is given. */
  readonly label: string;
  readonly value: string;
  readonly placeholder?: string;
  /** A caller's own class beside `ui-search` (its margin in the panel). */
  readonly className?: string;
  /** Names the clear button; without it the field has none, as before. */
  readonly clearLabel?: string;
  /**
   * The list the field moves through while it keeps the focus (arrow keys, Enter): the list's id and the highlighted
   * row's, so a screen reader hears each row as the highlight reaches it.
   */
  readonly suggests?: { readonly listId: string; readonly activeId: string | undefined };
  readonly onChange: (value: string) => void;
}) {
  const clearable = clearLabel !== undefined;
  const classes = ['ui-search', clearable ? 'clearable' : '', className ?? ''].filter((name) => name !== '').join(' ');
  return (
    <label className={classes}>
      <SearchIcon size={14} className="ui-search-icon" />
      <input
        type="search"
        aria-label={label}
        {...(suggests === undefined
          ? {}
          : {
              role: 'combobox',
              'aria-autocomplete': 'list' as const,
              'aria-expanded': true,
              'aria-controls': suggests.listId,
              'aria-activedescendant': suggests.activeId,
            })}
        placeholder={placeholder ?? label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          // Only a field with text takes the key, so Escape on an empty one still reaches the panel.
          if (clearable && event.key === 'Escape' && value.length > 0) {
            event.stopPropagation();
            onChange('');
          }
        }}
      />
      {clearable && value.length > 0 && (
        <button
          type="button"
          className="ghost ui-search-clear"
          aria-label={clearLabel}
          onClick={(event) => {
            // The field keeps the focus, so the person types the next search straight away.
            event.preventDefault();
            event.currentTarget.parentElement?.querySelector('input')?.focus();
            onChange('');
          }}
        >
          <CloseIcon size={12} />
        </button>
      )}
    </label>
  );
}
