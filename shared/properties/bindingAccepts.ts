// The kinds of value a bindable field can say it takes, so the data picker can
// grey out every row of another kind: a loop's Source and a list prop take a
// list, a text prop takes text, a switch takes true or false. One list, read by
// the picker (src/features/props/dataPickerAccepts.ts) and by every field that
// opens it, so a kind is added in one place and every switch over it is checked.
//
// A field that takes anything (an element's content, an attribute, a condition)
// says nothing, and the picker dims nothing for it. `media` is text or an image:
// a `src` takes an address written out as well as an imported picture.

export const BINDING_ACCEPTS = ['text', 'number', 'boolean', 'list', 'object', 'image', 'media'] as const;

/** The one kind of value a field takes. */
export type BindingAccepts = (typeof BINDING_ACCEPTS)[number];
