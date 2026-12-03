// A CMS field drawn as a component prop field, so the two read and work alike:
// the same label (blue once set), the same help `?`, the same text box, number
// stepper, True/False switch and dropdown, and the same `{}` beside a dropdown
// to type a value it does not list. Text, numbers, switches and choices go
// through the props panel's own PropField; everything else (images, lists,
// references, rich text, groups) keeps its own control under the same label
// row (CmsFieldFrame).
//
// CMS values are plain data, never code, so code access is off: there is no
// data-binding handle, and `{}` opens a plain text box rather than the
// expression editor.
//
// A prop field holds what fits in a source attribute (LIMITS.attrCharsMax). A
// CMS text can be far longer (a sermon transcript), so text past that limit
// gets the same growing box outside PropField instead of breaking it.
import { useContext, useState, type ReactNode } from 'react';
import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';
import { REMOTE_SCHEMA_LIMITS } from '../../../shared/properties/cmsRemoteSchema';
import AutoTextarea from '../../ui/AutoTextarea';
import type { Attr } from '../../../shared/page/pageNodeTypes';
import { CodeAccess } from '../../ui/CodeAccess';
import { BracesIcon, DropletIcon, FieldSwitchIcon, TextIcon } from '../../ui/Icons';
import { CmsColorInput } from './CmsColorInput';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CSS_COLOR } from './cmsSchema';
import PropField from '../props/PropField';
import PropTip from '../props/PropTip';
import { PropHoverPreviewContext, PropValuePolicyContext } from '../props/propValuePolicy';
import { suggestedOptions } from './cmsSuggestions';
import { videoLinkOf } from '../../../shared/properties/linkPreview';
import { VideoLinkCard } from './VideoLinkCard';
import { CAPTION_LABEL_FOR } from '../../ui/captionLabel';
import { FieldMarksContext, NO_FIELD_MARKS } from '../../ui/fieldIssue';
import { FieldIssueMark } from '../../ui/FieldIssueMark';

export type CmsScalar = string | number | boolean;
export type CmsScalarKind = 'string' | 'text' | 'number' | 'boolean';

export function CmsPropField(props: {
  readonly name: string;
  /** The `?` beside the name: what the field is for, and whether it is required. */
  readonly help: string;
  readonly kind: CmsScalarKind;
  /** Fixed choices (a schema's `options.list`); none means free text, or suggestions. */
  readonly options: readonly string[];
  readonly value: CmsScalar | undefined;
  readonly onChange: (value: CmsScalar | undefined) => void;
}) {
  const { kind, value } = props;
  const text = value === undefined ? undefined : String(value);
  const suggested = kind === 'string' ? suggestedOptions(props.name, text) : [];
  const options = props.options.length > 0 ? props.options : suggested;
  assert(options.length <= 256, 'A CMS field offers a dropdown’s worth of choices');
  const type = options.length > 0 ? 'enum' : kind;
  const color = kind === 'string' && options.length === 0 && looksLikeColor(props.name, text);
  if (color) {
    return <CmsColorField {...props} value={text ?? ''} />;
  }
  if (text !== undefined && text.length > LIMITS.attrCharsMax) {
    return <CmsLongText {...props} value={text} />;
  }
  if (kind === 'boolean') {
    // A CMS switch is on or off, so it is a toggle rather than a True/False pair.
    return (
      <CmsFieldFrame
        name={props.name}
        help={props.help}
        icon={<FieldSwitchIcon size={12} />}
        // Off reads as the default it usually is: only a switch that is on is marked as set.
        set={value === true}
      >
        <CmsToggle on={value === true} onChange={(next) => props.onChange(next)} />
      </CmsFieldFrame>
    );
  }
  // A link to a video shows what it links to, under the field (VideoLinkCard.tsx).
  const video = kind === 'string' && text !== undefined ? videoLinkOf(text) : undefined;
  return (
    // Explicit choices stay explicit, as in a recipe: a CMS stores what was picked.
    <PropValuePolicyContext.Provider value="defaults">
      <CodeAccess.Provider value={false}>
        <PropHoverPreviewContext.Provider value={false}>
          <PropField
            field={{
              name: props.name,
              type,
              optional: true,
              ...(options.length > 0 ? { options } : {}),
              ...(props.help ? { doc: props.help } : {}),
            }}
            value={toAttr(kind, value)}
            onChange={(next) => {
              // A number half-typed ("-", "1e") is not one yet: keep the last one.
              if (kind === 'number' && partialNumber(next)) {
                return;
              }
              props.onChange(fromAttr(kind, next));
            }}
          />
          {video && <VideoLinkCard link={video} onRemove={() => props.onChange(undefined)} />}
        </PropHoverPreviewContext.Provider>
      </CodeAccess.Provider>
    </PropValuePolicyContext.Provider>
  );
}

// A colour field: the picker, or with `{}` a plain box for any other value,
// as a prop dropdown has (a CMS may hold `transparent` or a variable there).
function CmsColorField(props: {
  readonly name: string;
  readonly help: string;
  readonly value: string;
  readonly onChange: (value: CmsScalar | undefined) => void;
}) {
  const translate = useTranslate();
  const [plain, setPlain] = useState(false);
  const change = (next: string) => props.onChange(next === '' ? undefined : next);
  return (
    <CmsFieldFrame
      name={props.name}
      help={props.help}
      icon={<DropletIcon size={12} />}
      set={props.value !== ''}
      plain={{ on: plain, onToggle: () => setPlain(!plain), useTitle: translate('cms.prop.useColourPicker') }}
    >
      {plain ? (
        <input value={props.value} onChange={(event) => change(event.target.value)} />
      ) : (
        <CmsColorInput value={props.value} label={props.name} onChange={change} />
      )}
    </CmsFieldFrame>
  );
}

// Text longer than a prop field holds: the growing box PropField shows for
// prose, under the same label row, bounded by what a CMS value may hold.
function CmsLongText(props: {
  readonly name: string;
  readonly help: string;
  readonly value: string;
  readonly onChange: (value: CmsScalar | undefined) => void;
}) {
  assert(props.value.length > LIMITS.attrCharsMax, 'Long CMS text is past a prop field');
  assert(LIMITS.attrCharsMax < REMOTE_SCHEMA_LIMITS.valueCharsMax, 'A CMS value holds more than an attribute');
  return (
    <CmsFieldFrame name={props.name} help={props.help} icon={<TextIcon size={12} />} set>
      <AutoTextarea
        value={props.value}
        minRows={3}
        maxLength={REMOTE_SCHEMA_LIMITS.valueCharsMax}
        onChange={(event) => props.onChange(event.target.value === '' ? undefined : event.target.value)}
      />
    </CmsFieldFrame>
  );
}

// A CSS colour (hex, rgb, hsl and the like), or an empty field named for a colour ("Main colour").
function looksLikeColor(name: string, text: string | undefined): boolean {
  if (text !== undefined && text !== '') {
    return CSS_COLOR.test(text.trim());
  }
  return /colou?r$/i.test(name.trim());
}

/** An on/off switch: the knob slides, and the word beside it says which. */
export function CmsToggle(props: { readonly on: boolean; readonly onChange: (on: boolean) => void }) {
  const translate = useTranslate();
  return (
    <button type="button" role="switch" aria-checked={props.on} className={`cms-toggle ${props.on ? 'on' : ''}`} onClick={() => props.onChange(!props.on)}>
      <span className="cms-toggle-knob" />
      <span className="cms-toggle-label">{props.on ? translate('cms.toggle.on') : translate('cms.toggle.off')}</span>
    </button>
  );
}

/** Any other CMS control under the same label row a prop field has. */
export function CmsFieldFrame(props: {
  readonly name: string;
  /** The `?` beside the name: what the field is for, and whether it is required. */
  readonly help: string;
  readonly icon: ReactNode;
  readonly set: boolean;
  /** The props panel's `{}`: between the field's own control and a plain text box. */
  readonly plain?: {
    readonly on: boolean;
    readonly onToggle: () => void;
    /** The tooltip while `{}` is off, where it shows something other than a box for any value. */
    readonly offTitle?: string | undefined;
    /** The tooltip while `{}` is on: what the field's own control is, so it can be switched back to. */
    readonly useTitle: string;
  };
  readonly children: ReactNode;
}) {
  const { plain } = props;
  const translate = useTranslate();
  // Required, and what is wrong now, as the CMS field around this frame states them (RemoteField.tsx).
  const marks = useContext(FieldMarksContext);
  return (
    <div className="props-field">
      <label htmlFor={CAPTION_LABEL_FOR} onClick={(event) => event.preventDefault()}>
        <span className={`prop-label${props.set ? ' set' : ''}${marks.issue === undefined ? '' : ' has-issue'}`}>
          <span className="prop-label-icon">{props.icon}</span>
          {props.name}
        </span>
        <PropTip {...(props.help ? { text: props.help } : {})} />
        {plain && (
          <button
            type="button"
            className={`prop-expr-toggle${plain.on ? ' on' : ''}`}
            data-tooltip={plain.on ? plain.useTitle : (plain.offTitle ?? translate('cms.prop.typeAny'))}
            aria-label={plain.on ? plain.useTitle : (plain.offTitle ?? translate('cms.prop.typeAny'))}
            aria-pressed={plain.on}
            onClick={plain.onToggle}
          >
            <BracesIcon size={12} />
          </button>
        )}
        <FieldIssueMark marks={marks} />
      </label>
      {/* The marks are this field's: a list's items or a group's fields inside state their own, or none. */}
      <FieldMarksContext.Provider value={NO_FIELD_MARKS}>{props.children}</FieldMarksContext.Provider>
    </div>
  );
}

// A prop field holds text as a string and numbers and switches as code.
function toAttr(kind: CmsScalarKind, value: CmsScalar | undefined): Attr | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (kind === 'number' || kind === 'boolean') {
    return { type: 'expr', value: String(value) };
  }
  return { type: 'string', value: String(value) };
}

function fromAttr(kind: CmsScalarKind, attr: Attr | undefined): CmsScalar | undefined {
  if (attr === undefined || attr.type === 'bare' || attr.type === 'spread') {
    return undefined;
  }
  const text = attr.value;
  if (kind === 'boolean') {
    return text === 'true';
  }
  if (kind === 'number') {
    const number = Number(text);
    return text.trim() === '' || !Number.isFinite(number) ? undefined : number;
  }
  return text === '' ? undefined : text;
}

function partialNumber(attr: Attr | undefined): boolean {
  if (attr === undefined || attr.type === 'bare' || attr.type === 'spread') {
    return false;
  }
  return attr.value.trim() !== '' && !Number.isFinite(Number(attr.value));
}
