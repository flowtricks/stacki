// Copy, cut and paste in the Content field (RichContent.tsx) with its data chips kept.
//
// A copy writes the selection three ways (richClipboard.ts says why): plain text and HTML in
// which each chip is the `{expression}` it stands for, and Stacki's own payload. A paste that
// carries a payload this version reads puts the same words, marks and chips back; any other
// paste, and a ⇧⌘V paste, is left to the field's ordinary paste of text and HTML.
import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';
import { RICH_CLIPBOARD_TYPE, parseRichClipboard, richClipboardPayload } from './richClipboard';
import { domToNodes, isChippable, nodesToHtml, type InlineNode } from './richContentModel';

/**
 * Writes the selection in `host` to `data` as a copy does. Returns false when there is no
 * selection inside the field to copy, which leaves the event to the browser.
 */
export function richCopySelection(host: HTMLElement, data: DataTransfer): boolean {
  const range = selectionIn(host);
  if (range === undefined) {
    return false;
  }
  const holder = host.ownerDocument.createElement('div');
  holder.append(range.cloneContents());
  const nodes = domToNodes(holder);
  // No chip is chippable here: each is written as the `{expression}` it stands for, readable anywhere.
  data.setData('text/plain', richPlainText(nodes));
  data.setData(
    'text/html',
    nodesToHtml(nodes, () => false),
  );
  const payload = richClipboardPayload(nodes);
  if (payload !== undefined) {
    data.setData(RICH_CLIPBOARD_TYPE, payload);
  }
  return true;
}

/**
 * Inserts what `data` holds under Stacki's own type at the caret, chips and all. Returns false
 * when it holds none, or one this version does not read, for the field's ordinary paste.
 */
export function richPasteChips(data: DataTransfer): boolean {
  const nodes = parseRichClipboard(data.getData(RICH_CLIPBOARD_TYPE));
  if (nodes === undefined) {
    return false;
  }
  const html = nodesToHtml(nodes, isChippable);
  if (html !== '') {
    document.execCommand('insertHTML', false, html);
  }
  return true;
}

/** The nodes as text another app shows: each chip as its `{expression}`, each break as a line break. */
export function richPlainText(nodes: readonly InlineNode[]): string {
  let out = '';
  // Depth-first, children before the rest of their level; bounded by the node count the field holds.
  const pending: InlineNode[] = [...nodes].reverse();
  for (let visited = 0; pending.length > 0; visited++) {
    assert(visited <= LIMITS.treeNodesMax, 'richPlainText: the node count is bounded');
    const node = pending.pop();
    assert(node !== undefined, 'richPlainText: a pending node exists');
    if (node.kind === 'text') {
      out += node.value;
    } else if (node.kind === 'expr') {
      out += node.value;
    } else if (node.name === 'br') {
      out += '\n';
    } else {
      pending.push(...[...(node.children ?? [])].reverse());
    }
  }
  return out;
}

function selectionIn(host: HTMLElement): Range | undefined {
  const selection = host.ownerDocument.getSelection();
  if (selection === null || selection.rangeCount === 0 || selection.isCollapsed) {
    return undefined;
  }
  const range = selection.getRangeAt(0);
  if (!host.contains(range.startContainer)) {
    return undefined;
  }
  if (!host.contains(range.endContainer)) {
    return undefined;
  }
  return range;
}
