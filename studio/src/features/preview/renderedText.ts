// Read confirmation from the untouched server document, never the live DOM that
// already contains optimistic edits. One walk of the document serves every pending edit.
export function renderedText(document: Document): ReadonlyMap<string, string | undefined> {
  const values = new Map<string, string | undefined>();
  const walker = document.createTreeWalker(document, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_COMMENT);
  // The walker visits each node of the document once, so a page of any size is read to its end.
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node instanceof Comment && node.data.startsWith('avb-s:')) {
      const path = node.data.slice(6);
      const text = node.nextSibling;
      const end = text?.nextSibling;
      if (text instanceof Text && end instanceof Comment && end.data === `avb-e:${path}`) {
        recordText(values, path, text.data);
      }
    } else if (node instanceof Element && node.childElementCount === 0) {
      // Slot helpers may remove comments. Only an entirely literal marked parent
      // can confirm this fallback; nested markup must keep its own text regions.
      const paths = node.getAttribute('data-avb-p') ?? '';
      for (const path of paths.split(' ').filter(Boolean)) {
        recordText(values, path, node.textContent ?? '');
      }
    }
  }
  return values;
}

function recordText(values: Map<string, string | undefined>, path: string, text: string) {
  const normalized = text.trim();
  if (values.has(path) && values.get(path) !== normalized) {
    values.set(path, undefined);
  } else if (!values.has(path)) {
    values.set(path, normalized);
  }
}
