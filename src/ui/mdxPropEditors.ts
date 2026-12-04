// Which typed editor an MDX component's prop takes, and the attribute each editor's value is written as
// (MdxComponentCard.tsx draws them). Kept apart from the card so the rules are tested without a browser.
import type { PropField } from '../../shared/properties/propSchema';
import type { MdxAttribute, MdxPropWrite } from './mdxComponentSource';

/** How a prop's value is edited, by its declared type. */
export type MdxPropEditor =
  | { readonly kind: 'text' }
  | { readonly kind: 'number' }
  | { readonly kind: 'switch' }
  | { readonly kind: 'choice'; readonly options: readonly string[] }
  | { readonly kind: 'code' };

/** The editor a schema prop takes: a choice of words, a switch, a number, text, or code for anything else. */
export function propEditor(field: Pick<PropField, 'type' | 'options' | 'numeric' | 'codeKind'>): MdxPropEditor {
  if (field.codeKind !== undefined) {
    return { kind: 'code' };
  }
  if (field.options !== undefined && field.options.length > 0 && field.numeric !== true) {
    return { kind: 'choice', options: field.options };
  }
  const type = field.type.replace(/\s*\|\s*undefined$/, '').trim();
  if (type === 'boolean') {
    return { kind: 'switch' };
  }
  if (type === 'number' || field.numeric === true) {
    return { kind: 'number' };
  }
  return type === 'string' ? { kind: 'text' } : { kind: 'code' };
}

/** The write a typed editor's new value makes: text as a string, a number and a switch as expressions. */
export function propWrite(editor: MdxPropEditor, value: string): MdxPropWrite {
  switch (editor.kind) {
    case 'text':
    case 'choice':
      return { kind: 'string', value };
    case 'number': {
      const number = Number(value);
      return value.trim() === '' || !Number.isFinite(number) ? { kind: 'remove' } : { kind: 'expression', code: String(number) };
    }
    case 'switch':
      return { kind: 'expression', code: value === 'true' ? 'true' : 'false' };
    case 'code':
      return value.trim() === '' ? { kind: 'remove' } : { kind: 'expression', code: value };
    default: {
      const exhaustive: never = editor;
      return exhaustive;
    }
  }
}

/** What a set attribute shows in its editor: a string's text, an expression's code, a bare flag as `true`. */
export function attributeShown(attribute: MdxAttribute | undefined): string | undefined {
  if (attribute === undefined) {
    return undefined;
  }
  switch (attribute.kind) {
    case 'string':
      return attribute.value;
    case 'expression':
      return attribute.code;
    case 'flag':
      return 'true';
    case 'spread':
      return attribute.code;
    default: {
      const exhaustive: never = attribute;
      return exhaustive;
    }
  }
}
