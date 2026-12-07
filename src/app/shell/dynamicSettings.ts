// The Settings panel for a loop item's `<Block>` (dynamicBlocks.ts): the fields of the component the item resolves to,
// each shown as the binding the page's source writes for it (dynamicBindings.ts): `<Block {...props} />` passes Hero's
// `eyebrow` as `props.eyebrow`, so the field is that purple chip, and the canvas shows the item's value. The page's own
// markup is never written: a value given in a field (a word typed over the chip, a picked image, a choice from the
// chip's menu) is written to the place in the data file the item's value was read from, as editing it in the CMS panel
// would, and the field shows the binding again. A prop the item leaves out is the empty field, so a value typed into it
// adds the key to the item, after Stacki asks (dynamicPropWrite.ts), and clearing it deletes the key again. Every write
// is one step of the editor's history.
//
// A value is written a moment after typing stops, or at once when the field commits. A field keeps its own text while
// it is focused, so the binding coming back never takes the caret.

import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { ShellView } from '../App';
import type { Attr } from '../../../shared/page/pageNode';
import type { DynamicCopy, DynamicTag } from '../../../shared/page/dynamicComponents';
import { assert } from '../../../shared/core/assert';
import { readCms, writeCms } from '../../features/cms/cmsBridge';
import { confirmDialog } from '../../ui/ConfirmDialog';
import type { Translator } from '../../../shared/properties/i18n/messageRef';
import type { EditorNode } from '../../editor/pageView';
import type { SetProp } from '../../features/props/propAttributes';
import type { ScanComponent } from '../../../shared/properties/projectScan';
import type { PropValues } from '../../features/props/propRules';
import { scannedComponentOf, selectedDynamicCopy } from './dynamicBlocks';
import { boundAttrs } from './dynamicBindings';
import { createDynamicPropWriter, type DynamicPropWriter, type DynamicWritePort } from './dynamicPropWrite';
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
  // The app is read through a ref: the writer outlives a render, and its question may be answered after several.
  const appRef = useRef(app);
  appRef.current = app;
  const writer = useMemo<DynamicPropWriter>(() => createDynamicPropWriter(desktopWritePort(appRef), translate), [translate]);
  const write = useCallback(
    (key: string, copy: DynamicCopy, name: string, bound: Attr | undefined, value: Attr | undefined): void => {
      void writer.write(key, { copy, name, bound, value });
    },
    [writer],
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
    const attrs = boundAttrs(copy, shown.tag);
    const states = dynamicFieldStates(copy, shown.tag, schema);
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
        write(timerKey, copy, name, bound, value);
        return;
      }
      timers.current.set(
        timerKey,
        setTimeout(() => {
          timers.current.delete(timerKey);
          write(timerKey, copy, name, bound, value);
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
 * unset (the panel draws it empty and dimmed), and an item that cannot be written is locked with the reason. Every
 * field carries its chips' facts.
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

// The writer's way to the window: the CMS files through cms:read and cms:write, Stacki's confirm dialog, the history.
function desktopWritePort(appRef: { readonly current: ShellView }): DynamicWritePort {
  const projectPath = (): string => appRef.current.project.path;
  return {
    read: async (rel) => {
      const read = await readCms(projectPath(), rel);
      return read.ok ? { ok: true, value: read.value.data } : read;
    },
    write: (rel, data) => writeCms(projectPath(), rel, data),
    confirm: async (question) => (await confirmDialog(question)) !== false,
    record: (command) => appRef.current.pushCommand(command),
    toast: (message) => appRef.current.showToast(message, 'error'),
    refresh: () => appRef.current.refreshDynamicTags(),
  };
}
