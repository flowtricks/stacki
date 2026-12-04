// One option of the Config screen as one row of the shared settings list (src/ui/settingsList), in the one layout
// every settings row has: a plain label (no icon; its one explanation is the label's tip), small cues after it, small
// actions at the end of its line, and the control under it in a narrow panel or in the fixed control column in a
// wide one (a switch sits beside its label). A row is in one of the states the host reports: not set (the control
// shows Astro's default as the value in effect, nothing marked), set plainly (editable, its label the blue set
// label whose menu resets it), set in code or written another way (a "Set in code" cue and the
// code as written, read-only, in the control's place, with a way to the file). Options another screen owns
// (redirects, packages) and options only code can hold show what is written and where to change it. The `{}`
// action swaps the control for the row's exact code.
import { useCallback, useState, type ReactNode } from 'react';
import type { ConfigOptionsState } from '../../../shared/properties/configOptions/configOptionsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import type { ConfigOtherView } from '../../lib/configOptionsHost';
import { CodeBlock, CodeInline } from '../../ui/CodeBlock';
import { BracesIcon } from '../../ui/Icons';
import { ResetLabel } from '../../ui/ResetLabel';
import { SettingsRow } from '../../ui/settingsList/SettingsRow';
import { SettingCodeValue } from '../../ui/settingTrace/SettingCodeValue';
import { useOpenSetting } from '../../ui/settingTrace/useOpenSetting';
import { SettingsAction, SettingsChip, SettingsReadOnly, SettingsValue } from '../../ui/settingsList/SettingsRowParts';
import { ChipsControl } from './ConfigChips';
import { ChoiceControl, SuggestedTextControl, SwitchControl, TextControl, type ControlProps } from './ConfigControls';
import { MapControl } from './ConfigMap';
import type { ConfigRowModel } from './configModel';
import { LocaleChoiceControl, LocaleListControl } from './ConfigLocales';
import { ConfigOwnRow, type ConfigOwnRows } from './ConfigOwnRow';
import { PrefetchControl } from './ConfigPrefetch';
import { RecordsControl } from './ConfigRecords';
import { fallbackText, optionHelp, optionLabel } from './configText';
import { CodeBraceButton } from '../../ui/CodeBraceButton';
import { parseOptionValue } from '../../../shared/properties/configOptions/configCatalog';
import type { TraceLiteral } from '../../../shared/properties/settingTrace/settingTraceContract';
import { assert } from '../../../shared/core/assert';

export interface ConfigRowProps {
  readonly row: ConfigRowModel;
  readonly state: ConfigOptionsState;
  /** The person may change options and the config may be written. */
  readonly editable: boolean;
  readonly propose: ControlProps['propose'];
  /** Opens astro.config at this option's line; undefined where the host has no code editor. */
  readonly openCode: (() => void) | undefined;
  readonly openView: (view: ConfigOtherView) => void;
  /** The row "Find a setting" opened the dialog at: drawn marked for a moment. */
  readonly found: boolean;
  /** The hosts of the rows that write their own changes (hosting mode, adapter, add-ons). */
  readonly own: ConfigOwnRows;
  /** The site's languages as drafted, which the default language and the fallbacks choose among. */
  readonly chosenLocales: readonly string[];
  /** A quiet helper line under the control (what another setting makes of this one); undefined for none. */
  readonly note?: string | undefined;
}

interface RowControl {
  readonly control: ReactNode;
  readonly controlKind: 'field' | 'switch';
}

/** The longest one-line summary of written code; the `{}` view shows all of it. */
const WRITTEN_CHARS_MAX = 80;

/** One line of code, for the read-only value in the control's place. */
function oneLine(code: string): string {
  const flat = code.replace(/\s+/g, ' ').trim();
  return flat.length > WRITTEN_CHARS_MAX ? `${flat.slice(0, WRITTEN_CHARS_MAX - 1)}…` : flat;
}

function names(items: readonly string[]): ReactNode {
  return items.map((name) => (
    <SettingsChip key={name}>
      <CodeInline text={name} className="config-chip-code" />
    </SettingsChip>
  ));
}

// What a read-only option lists under its value: the names it holds.
function readOnlyBelow(translate: Translator, row: ConfigRowModel, state: ConfigOptionsState): ReactNode {
  switch (row.option.id) {
    case 'vite.plugins':
      return state.plugins.kind === 'list' ? names(state.plugins.names) : undefined;
    case 'integrations':
      return state.integrations.length > 0 ? names(state.integrations.map((each) => each.name)) : undefined;
    case 'env.schema':
      if (state.envNames.kind === 'names') {
        return state.envNames.names.length > 0 ? names(state.envNames.names) : <SettingsValue>{translate('config.env.none')}</SettingsValue>;
      }
      return undefined;
    default:
      return undefined;
  }
}

// The way to change a row the screen only shows: the screen that owns it, or the file.
function ownerAction(translate: Translator, props: ConfigRowProps): ReactNode {
  const reason = props.row.option.readOnly;
  if (reason === 'redirects') {
    return <SettingsAction label={translate('config.openRedirects')} onClick={() => props.openView('redirects')} />;
  }
  if (reason === 'packages') {
    return <SettingsAction label={translate('config.openPackages')} onClick={() => props.openView('packages')} />;
  }
  return undefined;
}

/** `{}` at the end of a read-only value: astro.config at the option's own lines (key through value), not the top of the file. */
function OpenOptionBrace({ path, openCode }: { readonly path: readonly string[]; readonly openCode: () => void }) {
  const translate = useTranslate();
  const openSetting = useOpenSetting();
  return <CodeBraceButton label={translate('config.openCode')} onClick={() => openSetting(path, openCode)} />;
}

/** The control of an option the screen edits; a `code` option never reaches here (ConfigRow shows it read-only). */
function editor(props: ConfigRowProps, { disabled }: { readonly disabled: boolean }): RowControl {
  const { option, view } = props.row;
  const control: ControlProps = { option, view, disabled, propose: props.propose };
  const suggestions = option.curated?.suggestions;
  switch (option.control) {
    case 'switch':
      return { control: <SwitchControl {...control} />, controlKind: 'switch' };
    case 'dropdown':
      return { control: <ChoiceControl {...control} />, controlKind: 'field' };
    case 'number':
      return { control: <TextControl {...control} />, controlKind: 'field' };
    case 'text':
      if (option.formats.value === 'locale') {
        return { control: <LocaleChoiceControl {...control} chosen={props.chosenLocales} />, controlKind: 'field' };
      }
      return {
        control: suggestions === undefined ? <TextControl {...control} /> : <SuggestedTextControl {...control} suggestions={suggestions} />,
        controlKind: 'field',
      };
    case 'chips':
      if (option.formats.value === 'locale') {
        return { control: <LocaleListControl {...control} />, controlKind: 'field' };
      }
      return { control: <ChipsControl {...control} suggestions={suggestions} />, controlKind: 'field' };
    case 'map':
      return { control: <MapControl {...control} chosen={props.chosenLocales} />, controlKind: 'field' };
    case 'records':
      return { control: <RecordsControl {...control} />, controlKind: 'field' };
    case 'prefetch':
      return { control: <PrefetchControl {...control} />, controlKind: 'field' };
    case 'code':
      throw new Error('Assertion failed: an option held as code is shown read-only, never edited');
    default: {
      const exhaustive: never = option.control;
      return exhaustive;
    }
  }
}

/** Why a value typed for an option written in another file is refused, by the option's own rule; undefined when fine. */
function fieldProblem(translate: Translator, option: ConfigRowModel['option'], text: string): string | undefined {
  const value: unknown = option.type.kind === 'number' ? Number(text.trim()) : text.trim();
  try {
    parseOptionValue(option, value);
    return undefined;
  } catch {
    return translate('config.invalid', { option: optionLabel(translate, option) });
  }
}

// The value of a row the screen only shows, in the control's place: the code as written, or "Not set".
function shownValue(
  translate: Translator,
  row: ConfigRowModel,
  openCode: (() => void) | undefined,
  onWriter: (write: LiteralWriter | undefined) => void,
): ReactNode {
  const { view, option } = row;
  if (view.state === 'unset') {
    // Not a dimmed empty box, which reads as a disabled field: words that say why there is no field, and `{}` to write it.
    const why = option.readOnly === undefined ? translate('config.codeOnlyUnset') : translate('config.notSet');
    return (
      <SettingsReadOnly
        tone="note"
        end={openCode === undefined || option.readOnly !== undefined ? undefined : <OpenOptionBrace path={option.path} openCode={openCode} />}
      >
        {why}
      </SettingsReadOnly>
    );
  }
  // Written as code. A plain value in another file (`site: SITE_URL`, `export const SITE_URL = 'https://…'`) is the
  // row's own field, editing that value where it is written, with "From SITE_URL in src/consts.ts" under it; a value
  // only code decides stays read-only with `{}` (src/ui/settingTrace).
  if (view.state === 'code' && option.readOnly === undefined) {
    const label = optionLabel(translate, option);
    return (
      <SettingCodeValue
        path={option.path}
        fallback={<CodeInline text={oneLine(view.code)} language="typescript" className="config-read-only-code" />}
        tone="code"
        openLabel={translate('config.openCode')}
        openCode={openCode}
        hops="line"
        field={option.control === 'code' ? undefined : { label, check: (text) => fieldProblem(translate, option, text) }}
        onWriter={onWriter}
      />
    );
  }
  return (
    <SettingsReadOnly tone="code" end={openCode === undefined ? undefined : <OpenOptionBrace path={option.path} openCode={openCode} />}>
      <CodeInline text={oneLine(view.code)} language="typescript" className="config-read-only-code" />
    </SettingsReadOnly>
  );
}

/** The row's "?" tip: the option's explanation, then why it is read-only when the config writes it as code. */
function rowHelp(translate: Translator, row: ConfigRowModel): string {
  const help = optionHelp(translate, row.option);
  switch (row.view.state) {
    case 'code':
      return `${help} ${translate('config.setInCodeHelp')}`;
    case 'unsupported':
      return `${help} ${translate('config.writtenOtherHelp')}`;
    case 'unset':
    case 'value':
      return help;
    default: {
      const exhaustive: never = row.view;
      return exhaustive;
    }
  }
}

function cuesOf(translate: Translator, props: ConfigRowProps): ReactNode {
  const { option, supported } = props.row;
  const marks: ReactNode[] = [];
  // A value the config sets is the blue label (`setLabel`), as a set component prop: no separate dot.
  if (!supported) {
    marks.push(
      <SettingsChip key="version" tone="warn" tip={translate('config.newerAstroHelp', { current: props.state.astroVersion ?? '' })}>
        {translate('config.newerAstro', { version: option.since ?? '' })}
      </SettingsChip>,
    );
  }
  return marks.length === 0 ? undefined : <>{marks}</>;
}

export function ConfigRow(props: ConfigRowProps) {
  const translate = useTranslate();
  const { option, view } = props.row;
  if (option.readOnly !== 'ownRow') {
    return <OptionRow {...props} />;
  }
  return (
    <ConfigOwnRow
      id={option.id}
      row={{
        label: optionLabel(translate, option),
        help: optionHelp(translate, option),
        attributes: { 'data-option': option.id, 'data-state': view.state, 'data-group': option.group, ...(props.found ? { 'data-found': 'true' } : {}) },
      }}
      state={props.state}
      own={props.own}
      openCode={props.openCode}
      openView={props.openView}
    />
  );
}

/** Writes a new value into a constant where it is written (SettingCodeValue's reviewed literal edit). */
type LiteralWriter = (value: TraceLiteral) => void;

function isTraceLiteral(value: unknown): value is TraceLiteral {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

/**
 * The label of an option the config sets, drawn as a set component prop's (the blue label, src/ui/ResetLabel.tsx):
 * pressing it opens the reset menu. "Reset to default (Either way)" drafts the key's removal, written with the
 * section's other edits as one undo step. A value from a constant (`site: SITE_URL`) is reset where it is written:
 * the constant takes Astro's default through the same review and undo step as typing in the field, and the config
 * line is left as it is. Only when the constant cannot be written (a value only code decides, or Astro has no plain
 * default to write) is the reset disabled with the reason and "Open as code" offered. An option at Astro's default
 * keeps the plain label.
 */
function setLabel(translate: Translator, props: ConfigRowProps, writer: LiteralWriter | undefined): ((label: ReactNode) => ReactNode) | undefined {
  const { option, view, supported } = props.row;
  if (view.state === 'unset') {
    return undefined;
  }
  const fallback = option.fallback;
  const inConstant = view.state === 'code' && writer !== undefined && isTraceLiteral(fallback) && option.control !== 'code';
  const plain = (view.state === 'value' && option.control !== 'code') || inConstant;
  const resetReason = !plain ? translate('config.setInCodeHelp') : !props.editable || !supported ? translate('config.lookOnlyHelp') : undefined;
  const openCode = props.openCode;
  const reset = (): void => {
    if (inConstant) {
      assert(writer !== undefined, 'A constant is reset through its writer');
      assert(isTraceLiteral(fallback), 'A constant is reset to a plain default');
      writer(fallback);
    } else {
      props.propose([{ id: option.id, value: undefined }]);
    }
  };
  return (label) => (
    <span className="config-set-label" data-set="">
      <ResetLabel
        label={label}
        active
        tip={translate('config.setTip', { value: fallbackText(translate, option) })}
        resetText={translate('config.resetTo', { value: fallbackText(translate, option) })}
        resetDisabledReason={resetReason}
        onReset={reset}
        also={plain || openCode === undefined ? undefined : { label: translate('config.openCode'), icon: <BracesIcon size={12} />, run: openCode }}
      />
    </span>
  );
}

/** An option the section's draft edits, or only shows. */
function OptionRow(props: ConfigRowProps) {
  const translate = useTranslate();
  const [codeOn, setCodeOn] = useState(false);
  // How to write this row's constant, while it has one Stacki can write (SettingCodeValue reports it).
  const [writer, setWriter] = useState<LiteralWriter | undefined>();
  const onWriter = useCallback((write: LiteralWriter | undefined) => setWriter(() => write), []);
  const { option, view, supported } = props.row;
  const label = optionLabel(translate, option);
  const shownOnly = option.control === 'code' || view.state === 'code' || view.state === 'unsupported';
  // A row only shown already is its code; `{}` swaps an editable control for the code it writes.
  const actions = (
    <>
      {shownOnly && ownerAction(translate, props)}
      {!shownOnly && (
        <CodeBraceButton label={translate(codeOn ? 'config.code.hide' : 'config.code.show')} pressed={codeOn} onClick={() => setCodeOn(!codeOn)} />
      )}
    </>
  );
  const body: RowControl = codeOn
    ? {
        control: (
          <CodeBlock
            text={view.state === 'unset' ? `// ${translate('config.notSet')}: ${option.id}` : view.code}
            language="typescript"
            className="config-code"
            label={label}
          />
        ),
        controlKind: 'field',
      }
    : shownOnly
      ? { control: shownValue(translate, props.row, props.openCode, onWriter), controlKind: 'field' }
      : editor(props, { disabled: !props.editable || !supported });
  const listed = codeOn ? undefined : !shownOnly ? (
    props.note === undefined ? undefined : (
      <SettingsValue>{props.note}</SettingsValue>
    )
  ) : (
    readOnlyBelow(translate, props.row, props.state)
  );
  return (
    <SettingsRow
      attributes={{ 'data-option': option.id, 'data-state': view.state, 'data-group': option.group, ...(props.found ? { 'data-found': 'true' } : {}) }}
      label={label}
      labelAs={setLabel(translate, props, writer)}
      help={rowHelp(translate, props.row)}
      cues={cuesOf(translate, props)}
      actions={actions}
      control={body.control}
      controlKind={body.controlKind}
      {...(listed === undefined ? {} : { below: listed })}
    />
  );
}
