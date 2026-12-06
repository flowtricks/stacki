// The Settings panel for a loop item's `<Block>` (dynamicBlocks.ts): the fields of the component the item resolves to,
// with the values the item passes, each written back to the place in the data file it was read from. The page's own
// markup is never written: `<Block {...props} />` stays as it is, and the CMS item changes, as editing it in the CMS
// panel would.
//
// A value is shown at once (a draft over main's answer) and written a moment after typing stops, or at once when the
// field commits. A draft is dropped when main's answer reads it back, so typing never loses the caret to a late reply.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ShellView } from '../App';
import type { Attr } from '../../../shared/page/pageNode';
import type { Data } from '../../../shared/core/boundary';
import type { DataOrigin, DynamicCopy, DynamicTag } from '../../../shared/page/dynamicComponents';
import { dataWithPointer } from '../../../shared/page/dynamicComponents';
import { assert } from '../../../shared/core/assert';
import { copyAttrs, dataOfAttr } from '../../features/dynamicBlocks/dynamicCopies';
import { readCms, writeCms } from '../../features/cms/cmsBridge';
import type { Translator } from '../../../shared/properties/i18n/messageRef';
import type { EditorNode } from '../../editor/pageView';
import type { SetProp } from '../../features/props/propAttributes';
import type { ScanComponent } from '../../../shared/properties/projectScan';
import type { PropValues } from '../../features/props/propRules';
import { scannedComponentOf, selectedDynamicCopy } from './dynamicBlocks';

// Long enough for a run of keystrokes; short enough that the canvas follows the typing.
const WRITE_DELAY_MS = 300;

export interface DynamicSettings {
  /** The instance as the panel shows it: the component's tag with the item's values as its attributes. */
  readonly node: EditorNode;
  readonly component: ScanComponent;
  readonly onSetProp: SetProp;
  readonly onSetProps: (nodeId: string, patch: PropValues) => void;
}

export function useDynamicSettings(app: ShellView, translate: Translator): DynamicSettings | undefined {
  const selected = selectedDynamicCopy(app);
  const component = selected?.copy.outcome.kind === 'component' ? scannedComponentOf(app, selected.copy.outcome.component) : undefined;
  const copyKey = selected === undefined ? '' : `${selected.tag.path}#${selected.occurrence}`;
  const [drafts, setDrafts] = useState<{ readonly key: string; readonly values: Readonly<Record<string, Attr | undefined>> }>({ key: '', values: {} });
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  // Main's answer read the drafts back: they are what the item holds now.
  useEffect(() => {
    if (selected === undefined) {
      return;
    }
    const held = copyAttrs(selected.copy);
    setDrafts((current) => {
      const kept = Object.entries(current.values).filter(([name, value]) => !sameAttr(held[name], value));
      return kept.length === Object.keys(current.values).length ? current : { key: current.key, values: Object.fromEntries(kept) };
    });
  }, [selected]);
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) {
        clearTimeout(timer);
      }
    };
  }, []);
  const write = useCallback(
    (copy: DynamicCopy, name: string, value: Attr | undefined): void => {
      void writeDynamicProp(app, copy, name, value, translate);
    },
    [app, translate],
  );
  return useMemo(() => {
    if (selected === undefined || component === undefined) {
      return undefined;
    }
    const { copy } = selected;
    const shownDrafts = drafts.key === copyKey ? drafts.values : {};
    const attrs: Record<string, Attr> = { ...copyAttrs(copy) };
    for (const [name, value] of Object.entries(shownDrafts)) {
      if (value === undefined) {
        Reflect.deleteProperty(attrs, name);
      } else {
        attrs[name] = value;
      }
    }
    const shown = instanceNodeOf(app, selected.tag, component);
    if (shown === undefined) {
      return undefined;
    }
    const node: EditorNode = { ...shown, props: attrs, attrOrder: Object.keys(attrs) };
    const setProp: SetProp = (name, value, immediate) => {
      setDrafts((current) => ({ key: copyKey, values: { ...(current.key === copyKey ? current.values : {}), [name]: value } }));
      const timerKey = `${copyKey}|${name}`;
      const held = timers.current.get(timerKey);
      if (held !== undefined) {
        clearTimeout(held);
      }
      if (immediate === true) {
        timers.current.delete(timerKey);
        write(copy, name, value);
        return;
      }
      timers.current.set(
        timerKey,
        setTimeout(() => {
          timers.current.delete(timerKey);
          write(copy, name, value);
        }, WRITE_DELAY_MS),
      );
    };
    return {
      node,
      component,
      onSetProp: setProp,
      onSetProps: (_nodeId: string, patch: PropValues) => {
        for (const [name, value] of Object.entries(patch)) {
          setProp(name, value, true);
        }
      },
    };
  }, [app, selected, component, copyKey, drafts, write]);
}

// The selected tag's node, shown as the component it renders: a component's fields, never the tag's spread and class.
function instanceNodeOf(app: ShellView, tag: DynamicTag, component: ScanComponent): EditorNode | undefined {
  const node = app.selectedNode;
  assert(tag.path.length > 0, 'instanceNodeOf: the tag has a path');
  // A `<Block>` is a component node; a `<section.component>` the parser reads as an element.
  if (node?.kind === 'component' || node?.kind === 'element') {
    return { ...node, kind: 'component', name: component.name, dynamicTag: false, children: undefined };
  }
  return undefined;
}

function sameAttr(left: Attr | undefined, right: Attr | undefined): boolean {
  if (left === undefined || right === undefined) {
    return left === right;
  }
  return JSON.stringify(left) === JSON.stringify(right);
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

async function writeDynamicProp(app: ShellView, copy: DynamicCopy, name: string, value: Attr | undefined, translate: Translator): Promise<void> {
  const data = dataOfAttr(value);
  if (!data.ok) {
    app.showToast(translate('props.dynamic.notData', { name }), 'error');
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
  const next: Data | undefined = dataWithPointer(read.value.data, origin.pointer, data.value);
  if (next === undefined) {
    failed(origin.pointer.join('.'));
    return;
  }
  const written = await writeCms(app.project.path, rel, next);
  if (!written.ok) {
    failed(written.error);
    return;
  }
  app.refreshDynamicTags();
}
