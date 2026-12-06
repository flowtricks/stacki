// What the Navigator calls a node and draws beside it: the icon and label of its row.
// The Navigator's tree (src/features/structure/StructureTree.tsx) and the Audits panel's occurrence rows both
// read them from here, so a node is named the same in both places.
import React from 'react';
import type { PageNode, PairedNode } from '../../shared/page/pageNode';
import { classLabel, elementLabel } from '../editor/classNames';
import { isFragmentNode } from '../editor/liveClasses';
import type { Translator } from '../../shared/properties/i18n/messageRef';
import { ENGLISH_TRANSLATE } from '../../shared/properties/i18n/englishTranslator';
import { conditionLabel } from './conditionLabel';
import { readTemplateCode } from '../../shared/page/templateCode';
import {
  BranchIcon,
  CodeIcon,
  CommentIcon,
  CornerIcon,
  CustomElementIcon,
  ElementComponentIcon,
  FileIcon,
  RepeatIcon,
  TextIcon,
  astroAssetIcon,
  elementIcon,
} from './Icons';

export interface NodeDescription {
  readonly icon: React.ReactNode;
  readonly label: string;
  /** The row's tooltip, where the label is shorter than what it stands for (an `if`'s whole test). */
  readonly title?: string;
}

/** A node's Navigator icon and label; `live` is the class list the page rendered it with, when known. */
export function describeNode(node: PageNode, live: readonly string[] | undefined, translate: Translator = ENGLISH_TRANSLATE): NodeDescription {
  if (isFragmentNode(node)) {
    return { icon: <CustomElementIcon size={12} />, label: 'Fragment' }; // i18n-ignore: the name of Astro's <Fragment> element, a code word.
  }
  switch (node.kind) {
    case 'text':
      return { icon: <TextIcon size={12} />, label: truncate(node.value, 34) };
    case 'comment':
      return { icon: <CommentIcon size={12} />, label: truncate(node.value.trim(), 30) };
    case 'raw':
      return { icon: <CodeIcon size={12} />, label: node.name };
    case 'raw-line':
      return { icon: <CodeIcon size={12} />, label: truncate(node.value, 30) };
    case 'element':
      return describeElement(node, live);
    case 'chunk-group':
      return { icon: <FileIcon size={12} />, label: node.name };
    case 'expr':
      return describeExpression(node.value, translate);
    case 'map': {
      const at = node.head.indexOf('.map');
      return {
        icon: <RepeatIcon size={12} />,
        label: at > 0 ? node.head.slice(0, at + 4) : truncate(node.head, 24),
      };
    }
    case 'function':
      // Markup a function draws: its code is its first row (TemplateCodeRow.tsx), its markup the rows after.
      return { icon: <CodeIcon size={12} />, label: translate('structure.function.label'), title: translate('structure.function.tip') };
    case 'cond': {
      // In words a designer reads ("if Variant = Play"), cut short; the test as written is the tooltip.
      const described = conditionLabel(node.test, translate);
      return { icon: <BranchIcon size={12} />, label: described.label, title: described.title };
    }
    case 'branch':
      return { icon: <CornerIcon size={12} />, label: node.name === 'else' ? 'else' : 'then' };
    case 'component':
      return describeComponent(node);
  }
}

// An expression is its own text, cut short. One that runs statements of its own and then draws markup, `{(() => {
// const x = …; return <p>{x}</p>; })()}`, is code that draws part of the page: it reads as Code, with what it
// declares, and the whole expression as its tooltip. Its markup is not the page's to place, so it has no rows.
function describeExpression(value: string, translate: Translator): NodeDescription {
  const code = readTemplateCode(value, 'expression');
  if (code === undefined) {
    return { icon: <CodeIcon size={12} />, label: truncate(value.replace(/\s+/g, ' '), 34) };
  }
  const names = code.names.map((entry) => entry.name);
  const label = translate('structure.code.label');
  return {
    icon: <CodeIcon size={12} />,
    label: names.length === 0 ? label : truncate(`${label} · ${names.join(', ')}`, 34),
    title: translate('structure.code.expressionTip'),
  };
}

function describeElement(node: PairedNode, live?: readonly string[]) {
  return { icon: elementIcon(node.name), label: truncate(labelWithLive(node, live), 40) };
}

// The source's label, or the class the page rendered with when the source only has a tag.
function labelWithLive(node: PairedNode, live: readonly string[] | undefined): string {
  const source = elementLabel(node);
  const rendered = live?.[0];
  if (source !== node.name) {
    return source;
  }
  return rendered === undefined ? source : classLabel(rendered);
}

function describeComponent(node: PairedNode) {
  if (node.dynamicTag) {
    // The tag as the source writes it, `Block {...(props as any)}`: a loop renders it once per item, each a different
    // component, so the class one copy happened to render with would name the tag after a single item.
    const spreads = (node.attrOrder ?? Object.keys(node.props ?? {})).flatMap((name) => {
      const attr = node.props?.[name];
      return attr?.type === 'spread' ? [`{...${attr.value}}`] : [];
    });
    return { icon: <CustomElementIcon size={12} />, label: truncate([node.name, ...spreads].join(' '), 40), title: [node.name, ...spreads].join(' ') };
  }
  // Central icons snap to 12/16/20, so a requested 14 drew at 16 beside the 12px element icons. Rows use 12.
  // 'inherit': the row colours its own icon (component green, like the label), so Astro's brand orange must not override it.
  if (node.astroAsset) {
    return { icon: astroAssetIcon(node.name, 12, undefined, 'inherit'), label: node.name };
  }
  return { icon: <ElementComponentIcon size={12} />, label: node.name };
}

/** A label cut to `lengthMax` characters, ending in an ellipsis when cut. */
export function truncate(value: string, lengthMax: number): string {
  return value.length > lengthMax ? `${value.slice(0, lengthMax - 1)}…` : value;
}
