// GFM's task lists and footnotes in the rich text editor, as DOM commands on the editor's content. A task item is an
// `<li class="task">` (`done` when ticked) whose box is drawn by CSS and toggled by a press on it; a footnote is a
// reference `<sup>` in the text and a note `<div>` that holds its paragraphs (shared/page/markdownAstro.ts). The
// writer (markdownWrite.ts) turns both back into `- [ ]` and `[^1]`.
import { assert } from '../../shared/core/assert';
import { NOTE_ATTRIBUTE, NOTE_CLASS, NOTE_REF_CLASS } from '../../shared/page/markdownAstro';
import { TASK_CLASS, TASK_DONE_CLASS } from '../../shared/page/markdownRead';

/** How wide a task's box and its gap are, from the item's start edge (richText.css `li.task`). */
export const TASK_BOX_PX = 22;

/** The task item a press landed on the box of; undefined for a press anywhere else. */
export function taskBoxAt(target: EventTarget | undefined, clientX: number): HTMLLIElement | undefined {
  if (!(target instanceof HTMLLIElement) || !target.classList.contains(TASK_CLASS)) {
    return undefined;
  }
  const box = target.getBoundingClientRect();
  const rtl = getComputedStyle(target).direction === 'rtl';
  const offset = rtl ? box.right - clientX : clientX - box.left;
  return offset >= 0 && offset <= TASK_BOX_PX ? target : undefined;
}

/** Ticks a task, or clears its tick. */
export function toggleTask(item: HTMLLIElement): void {
  assert(item.classList.contains(TASK_CLASS), 'toggleTask: a task item');
  const was = item.classList.contains(TASK_DONE_CLASS);
  item.classList.toggle(TASK_DONE_CLASS);
  assert(item.classList.contains(TASK_DONE_CLASS) !== was, 'toggleTask: the tick flipped');
}

/**
 * The list the caret is in becomes a task list, or a plain list again when it is one already. Returns false when the
 * caret is in no list: the caller makes one first (the toolbar's bulleted list) and asks again.
 */
export function toggleTaskList(host: HTMLElement): boolean {
  const list = caretElement(host)?.closest('ul, ol');
  if (list === null || list === undefined || !host.contains(list)) {
    return false;
  }
  const items = Array.from(list.children).filter((child): child is HTMLLIElement => child instanceof HTMLLIElement);
  const tasks = items.length > 0 && items.every((item) => item.classList.contains(TASK_CLASS));
  for (const item of items) {
    if (tasks) {
      item.classList.remove(TASK_CLASS, TASK_DONE_CLASS);
      if (item.classList.length === 0) {
        item.removeAttribute('class');
      }
    } else {
      item.classList.add(TASK_CLASS);
    }
  }
  return true;
}

/**
 * A footnote at the caret: a reference with the next free number, and its note at the end of the text, where the caret
 * goes to write it. Numbered notes are numbered again in the order their references read.
 */
export function insertFootnote(host: HTMLElement): HTMLElement | undefined {
  const document = host.ownerDocument;
  const labels = new Set(Array.from(host.querySelectorAll(`[${NOTE_ATTRIBUTE}]`)).map((element) => element.getAttribute(NOTE_ATTRIBUTE) ?? ''));
  let number = 1;
  while (labels.has(String(number)) && number <= labels.size) {
    number += 1;
  }
  const label = String(number);
  const before = new Set(host.querySelectorAll(`sup.${NOTE_REF_CLASS}`));
  document.execCommand('insertHTML', false, `<sup class="${NOTE_REF_CLASS}" ${NOTE_ATTRIBUTE}="${label}" contenteditable="false">${label}</sup>`);
  const reference = Array.from(host.querySelectorAll(`sup.${NOTE_REF_CLASS}`)).find((element) => !before.has(element));
  if (reference === undefined) {
    return undefined;
  }
  const note = document.createElement('div');
  note.className = NOTE_CLASS;
  note.setAttribute(NOTE_ATTRIBUTE, label);
  const paragraph = document.createElement('p');
  paragraph.append(document.createElement('br'));
  note.append(paragraph);
  host.append(note);
  renumberNotes(host);
  document.getSelection()?.collapse(paragraph, 0);
  assert(host.contains(note), 'insertFootnote: the note is in the text');
  return note;
}

/**
 * Numbered notes take the numbers 1, 2, 3 … in the order their references first read, and every reference and note
 * follows. Notes named with words (`[^source]`) keep their names, so a numbered one is left alone beside them too.
 */
export function renumberNotes(host: HTMLElement): void {
  const references = Array.from(host.querySelectorAll(`sup.${NOTE_REF_CLASS}`));
  const notes = Array.from(host.querySelectorAll(`div.${NOTE_CLASS}`));
  const all = [...references, ...notes].map((element) => element.getAttribute(NOTE_ATTRIBUTE) ?? '');
  if (all.some((label) => !/^\d+$/.test(label))) {
    return;
  }
  const order = new Map<string, string>();
  for (const reference of references) {
    const label = reference.getAttribute(NOTE_ATTRIBUTE) ?? '';
    if (!order.has(label)) {
      order.set(label, String(order.size + 1));
    }
  }
  // A note no reference reads keeps a number after theirs.
  for (const note of notes) {
    const label = note.getAttribute(NOTE_ATTRIBUTE) ?? '';
    if (!order.has(label)) {
      order.set(label, String(order.size + 1));
    }
  }
  for (const element of [...references, ...notes]) {
    const next = order.get(element.getAttribute(NOTE_ATTRIBUTE) ?? '');
    assert(next !== undefined, 'renumberNotes: every label has its number');
    element.setAttribute(NOTE_ATTRIBUTE, next);
    if (element.localName === 'sup') {
      element.textContent = next;
    }
  }
  assert(order.size <= all.length, 'renumberNotes: no more numbers than labels');
}

function caretElement(host: HTMLElement): Element | undefined {
  const node = host.ownerDocument.getSelection()?.anchorNode ?? undefined;
  if (node === undefined || !host.contains(node)) {
    return undefined;
  }
  return node instanceof Element ? node : (node.parentElement ?? undefined);
}
