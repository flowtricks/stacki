// The rich text editor's toolbar: one row with the block the caret is in, the tools that fit, and a More button that
// holds the rest. Which tools fit is measured from the row (useToolbarFit.ts), in the order richToolbarModel.ts gives:
// a narrow field keeps Bold, Italic and Link, a wide one shows more, and every tool is always on the row or in the menu.
// Each control shows whether it applies where the caret is, and its tooltip names its keyboard shortcut; the shortcuts
// work whether or not a tool is on the row. Buttons never take focus from the text, and the menu's rows act on the
// selection the editor saved (HtmlField.tsx `restore`), so a tool acts where the caret was either way.
//
// Undo and Redo are tools only on a touch screen (coarsePointer.ts): with a keyboard, ⌘Z and ⇧⌘Z do them and a button
// would only crowd the row.
import { useCallback, useEffect, type ReactNode, type RefCallback } from 'react';
import { useCoarsePointer } from './coarsePointer';
import { useTranslate } from '../lib/i18n/useTranslate';
import type { MessageKey, Translator } from '../lib/i18n/localeContext';
import Dropdown from './Dropdown';
import { MoreIcon } from './Icons';
import Menu, { useMenuTrigger, type MenuEntry } from './Menu';
import type { FormatState, RawBlock, RichTextAction } from './richTextCommands';
import type { Block } from './richTextModel';
import type { RichFeature } from './richTextFormat';
import { richToolsFor, splitTools, type RichTool } from './richToolbarModel';
import { MOD, RICH_TOOL_SPECS, richToolLabel, type FieldTool } from './richToolbarTools';
import { useToolbarFit } from './useToolbarFit';

export { MOD } from './richToolbarTools';

interface Props {
  readonly format: FormatState;
  /** Markup the editor cannot show locks the controls; the field's `{}` still edits it as code. */
  readonly locked: boolean;
  readonly onAction: (action: RichTextAction) => void;
  /** Inserts a project image; absent where the field holds no images. */
  readonly onImage?: (() => void) | undefined;
  /** GFM's table, task list and footnote; absent where the body's format has no GFM. */
  readonly onGfm?: ((tool: Exclude<FieldTool, 'image' | 'component'>, anchor: HTMLElement | undefined) => void) | undefined;
  /** What a Markdown body can hold (richTextFormat.ts), which decides its block tools; absent for an HTML field. */
  readonly features?: ReadonlySet<RichFeature> | undefined;
  /** Opens the menu that inserts a project component; absent where the body holds none. */
  readonly onComponent?: (() => void) | undefined;
}

// Labels are keys, translated where the toolbar draws them: a module-level constant cannot call a hook.
const BLOCK_CHOICES: readonly {
  readonly value: Block;
  readonly label: MessageKey;
  readonly level?: number;
  readonly hint: string;
}[] = [
  { value: 'p', label: 'ui.htmlToolbar.paragraph', hint: `${MOD}⌥0` },
  { value: 'h1', label: 'ui.htmlToolbar.heading', level: 1, hint: '#' },
  { value: 'h2', label: 'ui.htmlToolbar.heading', level: 2, hint: '##' },
  { value: 'h3', label: 'ui.htmlToolbar.heading', level: 3, hint: '###' },
  { value: 'h4', label: 'ui.htmlToolbar.heading', level: 4, hint: '####' },
  { value: 'h5', label: 'ui.htmlToolbar.heading', level: 5, hint: '#####' },
  { value: 'h6', label: 'ui.htmlToolbar.heading', level: 6, hint: '######' },
  { value: 'blockquote', label: 'ui.htmlToolbar.quote', hint: '>' },
  { value: 'pre', label: 'ui.htmlToolbar.codeBlock', hint: '```' },
];

export function HtmlToolbar(props: Props) {
  const { format, onAction, onImage, onGfm } = props;
  const translate = useTranslate();
  const touch = useCoarsePointer();
  const tools = richToolsFor({ image: onImage !== undefined, history: touch, features: props.features, gfm: onGfm !== undefined });
  const fit = useToolbarFit(tools.length);
  const split = splitTools(tools, fit.count ?? tools.length);
  const press = (tool: RichTool): void => {
    const action = RICH_TOOL_SPECS[tool].action;
    if (action === 'image') {
      onImage?.();
    } else if (action === 'component') {
      props.onComponent?.();
    } else if (action === 'table' || action === 'taskList' || action === 'footnote') {
      // The table's size picker opens under its button, or under More when the button is in the menu.
      const row = document.activeElement?.closest('.html-field') ?? undefined;
      const anchor = row?.querySelector<HTMLElement>(`[data-tool="${tool}"]`) ?? row?.querySelector<HTMLElement>('.html-tool-more') ?? undefined;
      onGfm?.(action, anchor ?? undefined);
    } else {
      onAction(action);
    }
  };
  const blockOptions = BLOCK_CHOICES.map((choice) => ({
    value: choice.value,
    label: translate(choice.label, { level: choice.level ?? 0 }),
    hint: choice.hint,
  }));
  return (
    <div className="html-toolbar" role="toolbar" aria-label={translate('ui.htmlToolbar.ariaLabel')}>
      <fieldset ref={fit.row} className="html-toolbar-controls" disabled={props.locked}>
        <Dropdown<Block | 'raw'>
          className="html-block-style"
          ariaLabel={translate('ui.htmlToolbar.textStyle')}
          // In a block that is its own source (a component, raw HTML, imports) the style names it and cannot change it:
          // turning a component into a heading would turn its code into text.
          value={format.raw === undefined ? format.block : 'raw'}
          disabled={format.raw !== undefined}
          // Choosing is a click: hovering a style must not restyle the text.
          livePreview={false}
          options={format.raw === undefined ? blockOptions : [...blockOptions, { value: 'raw' as const, label: rawLabel(format.raw, translate), hint: '' }]}
          onChange={(block) => {
            if (block !== 'raw') {
              onAction({ kind: 'block', block });
            }
          }}
        />
        {split.inline.map((tool) => {
          const spec = RICH_TOOL_SPECS[tool];
          return (
            <ToolButton
              key={tool}
              tool={tool}
              label={translate(richToolLabel(tool, format))}
              keys={spec.keys}
              pressed={spec.pressed(format)}
              onPress={() => press(tool)}
            >
              {spec.icon}
            </ToolButton>
          );
        })}
        <MoreTools sections={split.sections} format={format} more={fit.more} onPress={press} />
      </fieldset>
    </div>
  );
}

// What the text style reads in a block that is its own source: the component's name, or what kind of block it is.
function rawLabel(raw: RawBlock, translate: Translator): string {
  switch (raw.kind) {
    case 'component':
      return raw.name === '' ? translate('ui.richMdx.componentBlock') : raw.name;
    case 'html':
      return translate('ui.htmlToolbar.htmlBlock');
    case 'imports':
      return translate('ui.richMdx.importLines');
    default: {
      const exhaustive: never = raw;
      return exhaustive;
    }
  }
}

// The `⋯` at the end of the row and its menu of the tools the row has no room for, grouped, each with its icon, its
// name and, for one that can be on, the check that says it is on here. Idle (drawn but out of the flow and unseen) when
// every tool fits, so the row can still read a tool's width from it.
function MoreTools(props: {
  readonly sections: readonly (readonly RichTool[])[];
  readonly format: FormatState;
  readonly more: RefCallback<HTMLButtonElement>;
  readonly onPress: (tool: RichTool) => void;
}) {
  const translate = useTranslate();
  const trigger = useMenuTrigger();
  const idle = props.sections.length === 0;
  const { open, close } = trigger;
  const attachTrigger = trigger.ref;
  const attachMore = props.more;
  // One stable ref for both: the menu opens from this button, and the fit hook reads a tool's width from it.
  const attach = useCallback<RefCallback<HTMLButtonElement>>(
    (element) => {
      attachTrigger(element);
      attachMore(element);
    },
    [attachTrigger, attachMore],
  );
  // A row that widened until every tool fits leaves the menu nothing to hold; it closes rather than reopening later.
  useEffect(() => {
    if (idle && open) {
      close();
    }
  }, [idle, open, close]);
  const label = translate('ui.htmlToolbar.more');
  const entries: MenuEntry[] = [];
  props.sections.forEach((section, at) => {
    if (at > 0) {
      entries.push({ kind: 'divider', id: `divider-${String(at)}` });
    }
    for (const tool of section) {
      const spec = RICH_TOOL_SPECS[tool];
      const pressed = spec.pressed(props.format);
      entries.push({
        kind: 'item',
        id: tool,
        label: translate(richToolLabel(tool, props.format)),
        icon: spec.icon,
        ...(spec.keys === '' ? {} : { shortcut: spec.keys }),
        ...(pressed === undefined ? {} : { checked: pressed, checkRole: 'checkbox' as const }),
        onSelect: () => props.onPress(tool),
      });
    }
  });
  const anyOn = props.sections.some((section) => section.some((tool) => RICH_TOOL_SPECS[tool].pressed(props.format) === true));
  return (
    <>
      <button
        ref={attach}
        type="button"
        className={`html-tool html-tool-more${idle ? ' is-idle' : ''}${anyOn ? ' has-on' : ''}`}
        data-tooltip={label}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={trigger.open}
        aria-hidden={idle ? true : undefined}
        tabIndex={idle ? -1 : undefined}
        // The text keeps focus until the menu takes it, and with it the selection a row acts on.
        onMouseDown={(event) => event.preventDefault()}
        onClick={trigger.toggle}
      >
        <MoreIcon size={14} />
      </button>
      {!idle && <Menu open={open} anchor={trigger.anchor} entries={entries} label={label} placement="below-end" widthPxMin={200} onClose={close} />}
    </>
  );
}

function ToolButton(props: {
  readonly tool: RichTool;
  readonly label: string;
  readonly keys: string;
  readonly pressed: boolean | undefined;
  readonly children: ReactNode;
  readonly onPress: () => void;
}) {
  return (
    <button
      type="button"
      className="html-tool"
      data-tool={props.tool}
      data-tooltip={props.keys === '' ? props.label : `${props.label}  ${props.keys}`}
      aria-label={props.label}
      aria-pressed={props.pressed}
      // The text keeps focus, and with it the selection this acts on.
      onMouseDown={(event) => event.preventDefault()}
      onClick={props.onPress}
    >
      {props.children}
    </button>
  );
}
