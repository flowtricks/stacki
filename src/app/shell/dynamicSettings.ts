// The Settings panel for a loop item's `<Block>` (dynamicBlocks.ts): the fields of the component the item resolves to,
// each shown as the binding the page's source writes for it (dynamicBindings.ts): `<Block {...props} />` passes Hero's
// `eyebrow` as `props.eyebrow`, so the field is that purple chip, and the canvas shows the item's value. The page's own
// markup is never written: a value given in a field (a word typed over the chip, a picked image, a choice from the
// chip's menu) is written to the place in the data file the item's value was read from, as editing it in the CMS panel
// would, and the field shows the binding again.
//
// A value is written a moment after typing stops, or at once when the field commits. A field keeps its own text while
// it is focused, so the binding coming back never takes the caret.

import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { ShellView } from '../App';
import type { Attr } from '../../../shared/page/pageNode';
import type { Data } from '../../../shared/core/boundary';
import type { DataOrigin, DynamicCopy, DynamicTag } from '../../../shared/page/dynamicComponents';
import { dataWithPointer } from '../../../shared/page/dynamicComponents';
import { assert } from '../../../shared/core/assert';
import { readCms, writeCms } from '../../features/cms/cmsBridge';
import type { Translator } from '../../../shared/properties/i18n/messageRef';
import type { EditorNode } from '../../editor/pageView';
import type { SetProp } from '../../features/props/propAttributes';
import type { ScanComponent } from '../../../shared/properties/projectScan';
import type { PropValues } from '../../features/props/propRules';
import { scannedComponentOf, selectedDynamicCopy } from './dynamicBlocks';
import { boundAttrs, dataEditsOf, type DataEdit } from './dynamicBindings';
import { dynamicFieldStates, type DynamicFieldState } from './dynamicFieldStates';
import type { PropFieldExtra, PropFieldExtras } from '../../features/props/propFieldExtras';

// Long enough for a run of keystrokes; short enough that the canvas follows the typing.
const WRITE_DELAY_MS = 300;

export interface DynamicSettings {
  /** The instance as the panel shows it: the component's tag with each prop bound as the source passes it. */
  readonly node: EditorNode;
  readonly component: ScanComponent;
  readonly onSetProp: SetProp;
  readonly onSetProps: (nodeId: string, patch: PropValues) => void;
  /** Each field's state in the item's data (dynamicFieldStates.ts), as the field extras the panel reads. */
  readonly extras: PropFieldExtras;
}

export function useDynamicSettings(app: ShellView, translate: Translator): DynamicSettings | undefined {
  const selected = selectedDynamicCopy(app);
  const component = selected?.copy.outcome.kind === 'component' ? scannedComponentOf(app, selected.copy.outcome.component) : undefined;
  const copyKey = selected === undefined ? '' : `${selected.tag.path}#${selected.occurrence}`;
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) {
        clearTimeout(timer);
      }
    };
  }, []);
  const write = useCallback(
    (copy: DynamicCopy, name: string, bound: Attr | undefined, value: Attr | undefined): void => {
      void writeDynamicProp(app, copy, name, bound, value, translate);
    },
    [app, translate],
  );
  return useMemo(() => {
    if (selected === undefined || component === undefined) {
      return undefined;
    }
    const { copy } = selected;
    const tagNode = app.selectedNode;
    const shown = instanceNodeOf(tagNode, selected.tag, component);
    if (shown === undefined) {
      return undefined;
    }
    const schema = component.schema ?? [];
    const members = new Map(
      schema.flatMap((field) =>
        field.shape === undefined || field.shapeIsList === true ? [] : [[field.name, field.shape.map((member) => member.name)] as const],
      ),
    );
    const attrs = boundAttrs(
      copy,
      shown.tag,
      schema.map((field) => field.name),
      members,
    );
    const states = dynamicFieldStates(copy, shown.tag, schema, translate);
    const node: EditorNode = { ...shown.node, props: attrs, attrOrder: Object.keys(attrs) };
    const setProp: SetProp = (name, value, immediate) => {
      const bound = attrs[name];
      const timerKey = `${copyKey}|${name}`;
      const held = timers.current.get(timerKey);
      if (held !== undefined) {
        clearTimeout(held);
      }
      if (immediate === true) {
        timers.current.delete(timerKey);
        write(copy, name, bound, value);
        return;
      }
      timers.current.set(
        timerKey,
        setTimeout(() => {
          timers.current.delete(timerKey);
          write(copy, name, bound, value);
        }, WRITE_DELAY_MS),
      );
    };
    return {
      node,
      component,
      extras: (name: string) => fieldExtraOf(states.get(name), translate, () => setProp(name, undefined, true)),
      onSetProp: setProp,
      onSetProps: (_nodeId: string, patch: PropValues) => {
        for (const [name, value] of Object.entries(patch)) {
          setProp(name, value, true);
        }
      },
    };
  }, [app, selected, component, copyKey, write, translate]);
}

/**
 * A field's state as the panel's extras: a key the item holds clears by deleting it (`reset`), one it leaves out is
 * unset, and an item that cannot be written is locked with the reason. Every field carries its chips' facts.
 */
export function fieldExtraOf(state: DynamicFieldState | undefined, translate: Translator, clear: () => void): PropFieldExtra | undefined {
  if (state === undefined) {
    return undefined;
  }
  const facts = { chipFacts: state.chipFacts };
  const presence = state.presence.kind === 'present' ? { reset: clear } : { unset: true };
  if (state.writable) {
    return { ...facts, ...presence };
  }
  return { ...facts, ...(state.presence.kind === 'present' ? {} : { unset: true }), lockedReason: translate('props.dynamic.readOnly') };
}

// The selected tag's node, shown as the component it renders: a component's fields, never the tag's spread and class.
// The tag itself is kept beside it: its spread and its own attributes are what the fields are bound to.
function instanceNodeOf(
  node: ShellView['selectedNode'],
  tag: DynamicTag,
  component: ScanComponent,
):
  | {
      readonly node: EditorNode;
      readonly tag: { readonly props?: Readonly<Record<string, Attr>> | undefined; readonly attrOrder?: readonly string[] | undefined };
    }
  | undefined {
  assert(tag.path.length > 0, 'instanceNodeOf: the tag has a path');
  // A `<Block>` is a component node; a `<section.component>` the parser reads as an element.
  if (node?.kind === 'component' || node?.kind === 'element') {
    return {
      node: { ...node, kind: 'component', name: component.name, dynamicTag: false, children: undefined },
      tag: { props: node.props, attrOrder: node.attrOrder },
    };
  }
  return undefined;
}

/** Where a copy's prop lives in its data file: where it was read, or where the item's other props are. */
export function originOfProp(copy: DynamicCopy, name: string): DataOrigin | undefined {
  const read = copy.props.find((prop) => prop.name === name)?.origin;
  if (read !== undefined) {
    return read;
  }
  const home = copy.propsOrigin;
  return home === undefined ? undefined : { file: home.file, pointer: [...home.pointer, name] };
}

/** The data file's data with each edit written below `base`, in order; the failing edit's path when one cannot be. */
export function withEdits(
  data: Data,
  base: readonly (string | number)[],
  edits: readonly DataEdit[],
): { readonly ok: true; readonly value: Data } | { readonly ok: false; readonly error: string } {
  assert(edits.length > 0, 'withEdits: there is something to write');
  let next: Data = data;
  for (const edit of edits) {
    const pointer = [...base, ...edit.pointer];
    const written = dataWithPointer(next, pointer, edit.value);
    if (written === undefined) {
      return { ok: false, error: pointer.join('.') };
    }
    next = written;
  }
  return { ok: true, value: next };
}

async function writeDynamicProp(
  app: ShellView,
  copy: DynamicCopy,
  name: string,
  bound: Attr | undefined,
  value: Attr | undefined,
  translate: Translator,
): Promise<void> {
  const edits = dataEditsOf(bound, value);
  if (!edits.ok) {
    app.showToast(translate('props.dynamic.notData', { name }), 'error');
    return;
  }
  if (edits.value.length === 0) {
    return;
  }
  const origin = originOfProp(copy, name);
  // Only a data file under src/ is a CMS file the editor writes (cms:write); a value written in the page's markup is not data.
  if (origin === undefined || !origin.file.startsWith('src/')) {
    app.showToast(translate('props.dynamic.notData', { name }), 'error');
    return;
  }
  const rel = origin.file.slice('src/'.length);
  const failed = (reason: string): void => app.showToast(translate('props.dynamic.writeFailed', { name, file: origin.file, reason }), 'error');
  const read = await readCms(app.project.path, rel);
  if (!read.ok) {
    failed(read.error);
    return;
  }
  const next = withEdits(read.value.data, origin.pointer, edits.value);
  if (!next.ok) {
    failed(next.error);
    return;
  }
  const written = await writeCms(app.project.path, rel, next.value);
  if (!written.ok) {
    failed(written.error);
    return;
  }
  app.refreshDynamicTags();
}
