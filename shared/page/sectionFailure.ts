// A section of the canvas page that failed to render, and the placeholder that stands in its place.
//
// Astro renders a page as one piece: a component that throws as it renders (a prop it reads that is not there, a
// fetch that fails, an import that is undefined) ends the whole page, and the dev server answers with its error
// screen. On the canvas that meant one broken section took the whole page with it, and nothing on it could be
// selected or edited until the file was fixed somewhere else. The dev preview renders every component call through a
// guard instead (electron/previewServer/sectionGuard.ts): a component that throws is replaced by this placeholder,
// between the same canvas markers the component would have had, and the rest of the page renders as it would.
//
// The placeholder is drawn by the dev server, which does not know the editor's language, so it carries no words of
// its own: the component's name, the error's own words and the file, under a warning mark. The editor reads the same
// facts back from the frame (readSectionFailures, `avb:section-failures`) and says it in words, with a way to open
// the file (src/app/state/appSectionFailures.ts, Studio's usePreview.ts).
import { assert } from '../core/assert';

/** The placeholder's element: a custom tag, so no rule the site writes for `div` or `section` restyles it. */
export const SECTION_FAILURE_TAG = 'stacki-render-failure';

export const SECTION_FAILURE_ATTRIBUTES = {
  file: 'data-avb-failed-file',
  name: 'data-avb-failed-name',
  message: 'data-avb-failed-message',
} as const;

/** The frame's report to the editor: every placeholder on the page as it is now, none when the page is whole. */
export const SECTION_FAILURE_MESSAGE = 'avb:section-failures';

// Bounds on the frame's report, which crosses from the page to the editor. These bound an error's words and a file's
// path, not the page: a page may hold any number of failed sections, and every one is reported.
export const SECTION_FAILURE_LIMITS = {
  /** An error's words as the placeholder and the report carry them; the dev log keeps the whole stack. */
  messageCharsMax: 2_000,
  /** A component's name as the compiler wrote it. */
  nameCharsMax: 500,
  /** A project-relative path. */
  fileCharsMax: 4_096,
} as const satisfies Record<string, number>;

export interface SectionFailure {
  /** The component's name at its call site (`Hero` for `<Hero />`). */
  readonly name: string;
  /** The component's file, project-relative; the file that called it when the component has none of its own. */
  readonly file: string;
  /** The error's own words, its first line first. */
  readonly message: string;
}

/** The error's words for a placeholder: the message, or what the thrown value says of itself. */
export function sectionFailureMessage(thrown: unknown): string {
  const words = thrown instanceof Error ? thrown.message : String(thrown);
  // Terminal colours in a message (Vite's and some libraries' errors carry them) are not words.
  const ESCAPE = String.fromCharCode(27);
  const plain = words
    .split(ESCAPE)
    .map((part, index) => (index === 0 ? part : part.replace(/^\[[0-9;]*m/, '')))
    .join('');
  const trimmed = plain.trim();
  const message = trimmed === '' ? (thrown instanceof Error ? thrown.name : 'Error') : trimmed;
  return clip(message, SECTION_FAILURE_LIMITS.messageCharsMax);
}

/** The placeholder's markup: a warning mark, the component's name, the error's words and the file. */
export function sectionFailureHtml(failure: SectionFailure): string {
  assert(failure.name.length > 0, 'sectionFailureHtml: a failure names its component');
  assert(failure.file.length > 0, 'sectionFailureHtml: a failure names its file');
  const attributes = [
    `${SECTION_FAILURE_ATTRIBUTES.file}="${escapeText(failure.file)}"`,
    `${SECTION_FAILURE_ATTRIBUTES.name}="${escapeText(failure.name)}"`,
    `${SECTION_FAILURE_ATTRIBUTES.message}="${escapeText(failure.message)}"`,
  ].join(' ');
  // Inline, and every property the look depends on set: the site's own stylesheet is on this page.
  return (
    `<${SECTION_FAILURE_TAG} ${attributes} style="${PLACEHOLDER_STYLE}">` +
    WARNING_MARK +
    `<span style="${TEXT_STYLE}">` +
    `<strong style="${NAME_STYLE}">${escapeText(failure.name)}</strong>` +
    `<span style="${MESSAGE_STYLE}">${escapeText(failure.message)}</span>` +
    `<span style="${FILE_STYLE}">${escapeText(failure.file)}</span>` +
    `</span></${SECTION_FAILURE_TAG}>`
  );
}

/** What readSectionFailures reads: a document, or anything that finds elements by tag and reads their attributes. */
export interface SectionFailureHolder {
  readonly querySelectorAll: (selectors: string) => ArrayLike<{ readonly getAttribute: (name: string) => unknown }>;
}

/** Every placeholder under `root`, in page order: what the frame reports. */
export function readSectionFailures(root: SectionFailureHolder): readonly SectionFailure[] {
  const found: SectionFailure[] = [];
  for (const element of Array.from(root.querySelectorAll(SECTION_FAILURE_TAG))) {
    const failure = parseSectionFailure({
      name: element.getAttribute(SECTION_FAILURE_ATTRIBUTES.name),
      file: element.getAttribute(SECTION_FAILURE_ATTRIBUTES.file),
      message: element.getAttribute(SECTION_FAILURE_ATTRIBUTES.message),
    });
    if (failure !== undefined) {
      found.push(failure);
    }
  }
  return found;
}

/** The frame's report, or undefined when it is not one. A malformed entry fails the whole report. */
export function parseSectionFailures(input: unknown): readonly SectionFailure[] | undefined {
  if (!Array.isArray(input)) {
    return undefined;
  }
  const failures: SectionFailure[] = [];
  const entries: readonly unknown[] = input;
  for (const entry of entries) {
    const failure = parseSectionFailure(entry);
    if (failure === undefined) {
      return undefined;
    }
    failures.push(failure);
  }
  return failures;
}

/** One failure, checked: every field a non-empty string inside its bound. */
export function parseSectionFailure(input: unknown): SectionFailure | undefined {
  if (typeof input !== 'object' || input === null) {
    return undefined;
  }
  const name = boundedText(Reflect.get(input, 'name'), SECTION_FAILURE_LIMITS.nameCharsMax);
  const file = boundedText(Reflect.get(input, 'file'), SECTION_FAILURE_LIMITS.fileCharsMax);
  const message = boundedText(Reflect.get(input, 'message'), SECTION_FAILURE_LIMITS.messageCharsMax);
  if (name === undefined) {
    return undefined;
  }
  if (file === undefined) {
    return undefined;
  }
  if (message === undefined) {
    return undefined;
  }
  return { name, file, message };
}

/** Two reports that name the same failures in the same order are the same news. */
export function sectionFailuresKey(failures: readonly SectionFailure[]): string {
  return failures.map((failure) => `${failure.file}\u0000${failure.name}\u0000${failure.message}`).join('\u0001');
}

function boundedText(value: unknown, charsMax: number): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  if (value.length === 0) {
    return undefined;
  }
  if (value.length > charsMax) {
    return undefined;
  }
  return value;
}

function clip(text: string, charsMax: number): string {
  if (text.length <= charsMax) {
    return text;
  }
  return `${text.slice(0, charsMax - 1)}…`;
}

function escapeText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const PLACEHOLDER_STYLE = [
  'all:initial',
  'display:flex',
  'align-items:flex-start',
  'gap:12px',
  'box-sizing:border-box',
  'width:100%',
  'min-height:72px',
  'margin:0',
  'padding:16px 20px',
  'border-radius:8px',
  'background:repeating-linear-gradient(135deg,#fdeeee 0 10px,#fae3e3 10px 20px)',
  'color:#8a1f1f',
  "font:500 13px/1.45 system-ui,-apple-system,'Segoe UI',sans-serif",
  'text-align:left',
  'cursor:default',
].join(';');
const TEXT_STYLE = 'all:unset;display:flex;flex-direction:column;gap:2px;min-width:0;font:inherit;color:inherit';
const NAME_STYLE = 'all:unset;display:block;font-family:inherit;font-size:14px;font-weight:600;line-height:1.4;color:inherit';
const MESSAGE_STYLE = 'all:unset;display:block;font:inherit;color:inherit;overflow-wrap:anywhere;white-space:pre-wrap';
const FILE_STYLE = 'all:unset;display:block;font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;color:inherit;opacity:0.75;overflow-wrap:anywhere';
// Central's "warning" (src/ui/central/centralGeometry.tsx, compact), drawn in the placeholder's own colour.
const WARNING_MARK =
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" style="all:unset;display:block;flex:none;width:20px;height:20px;margin-top:1px;fill:none;color:inherit">' +
  '<path d="M12 8.75V12.75" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
  '<path d="M12 15.5002V15.4902" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
  '<path d="M2.79693 16.2276L10.2809 3.64094C11.0561 2.33714 12.9438 2.33714 13.719 3.64093L21.203 16.2276C21.9957 17.5608 21.035 19.2498 19.484 19.2498H4.516C2.96497 19.2498 2.00424 17.5608 2.79693 16.2276Z" stroke="currentColor" stroke-width="1.5" stroke-linecap="square"/>' +
  '</svg>';
