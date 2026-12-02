// The drawn row a `⋯` menu was opened from, found by its key, so a picker the menu opens is anchored to the row.
export function rowElement(key: string): HTMLElement | undefined {
  return document.querySelector<HTMLElement>(`.fm-manager [data-row-key="${CSS.escape(key)}"]`) ?? undefined;
}
