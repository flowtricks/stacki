// A rich text field's content (or a CMS list or group, StructuredCodeView.tsx) as
// its own code, highlighted and editable: what a field's `{}` shows. Every edit is written as
// typed, and opening the view writes nothing. The editor shows the bytes as they
// are, with no tab view of the indentation, and a file with Windows line endings
// keeps them, which CodeMirror's own document would not.
//
// It is drawn as the field itself, not a code window: one surface with the rich
// text editor's fill and inset, no line numbers, prose wrapped with list items
// hanging under their marker, and as tall as the content up to a bound. The line
// breaks around the content (a Markdown body opens with the blank line after its
// frontmatter and ends with the file's last newline) are kept as they are but not
// shown, so the code starts on its first word.
import { useRef } from 'react';
import { RangeSetBuilder, type Extension } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, highlightActiveLine, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { assert } from '../../shared/core/assert';
import CodeEditor from './CodeEditor';
import './richText.css';

export const RAW_CODE_LIMITS = {
  /** The widest hanging indent, in characters: past it a line wraps to the field's edge. */
  hangCharsMax: 24,
  /** The most lines one viewport pass decorates; CodeMirror draws only what is in view, far fewer. */
  linesPerPassMax: 10_000,
} as const;

/** Whether every line break of the text is a Windows one, and there is at least one. */
export function usesWindowsLineEndings(text: string): boolean {
  return text.includes('\r\n') && !/(^|[^\r])\n/.test(text);
}

/** The editor's text, which breaks lines with `\n`, in the line endings the content was opened with. */
export function withLineEndings(text: string, options: { readonly windows: boolean }): string {
  assert(!text.includes('\r\n'), 'The editor breaks lines with a newline alone');
  return options.windows ? text.replaceAll('\n', '\r\n') : text;
}

/** The content split into the line breaks before it, what is shown, and the line breaks after it. */
export interface CodeEdges {
  readonly lead: string;
  readonly core: string;
  readonly trail: string;
}

/** Splits off the line breaks that open and close the content; content of line breaks alone is all lead. */
export function codeEdges(text: string): CodeEdges {
  const lead = /^(?:\r?\n)*/.exec(text)?.[0] ?? '';
  const rest = text.slice(lead.length);
  const trail = /(?:\r?\n)*$/.exec(rest)?.[0] ?? '';
  const core = rest.slice(0, rest.length - trail.length);
  assert(lead + core + trail === text, 'The edges and the core are the whole content');
  assert(core === '' || (!core.startsWith('\n') && !core.endsWith('\n')), 'The core neither starts nor ends on a line break');
  return { lead, core, trail };
}

/** The content written for the editor's `core`: inside the edges it opened with, or nothing when emptied. */
export function withEdges(core: string, edges: Pick<CodeEdges, 'lead' | 'trail'>): string {
  return core === '' ? '' : edges.lead + core + edges.trail;
}

/** How many characters a wrapped line of `text` hangs under: its indentation and a list or quote marker. */
export function hangingIndentChars(text: string): number {
  const marker = /^[ \t]*(?:[-*+][ \t]+|\d{1,9}[.)][ \t]+|>[ \t]?)?/.exec(text)?.[0] ?? '';
  assert(text.startsWith(marker), 'The marker opens the line');
  // A line that is only a marker has nothing to wrap.
  return marker.length === text.length ? 0 : Math.min(marker.length, RAW_CODE_LIMITS.hangCharsMax);
}

export default function RawCodeView(props: {
  readonly value: string;
  readonly language: 'markdown' | 'html' | 'json' | 'yaml';
  readonly onChange: (value: string) => void;
}) {
  // Kept from when the view opened: deleting every line break must not forget them.
  const windows = useRef(usesWindowsLineEndings(props.value));
  // Kept from when the view opened, so a line break typed at the end stays in the code rather than joining the edge.
  const edges = useRef(codeEdges(props.value));
  const opened = edges.current;
  const inside = props.value.startsWith(opened.lead) && props.value.endsWith(opened.trail) && props.value.length >= opened.lead.length + opened.trail.length;
  if (!inside) {
    // The content changed from outside to one these edges are not around: its own edges, from now on.
    edges.current = codeEdges(props.value);
  }
  const { lead, trail } = edges.current;
  const core = props.value.slice(lead.length, props.value.length - trail.length);
  assert(lead + core + trail === props.value, 'What is shown sits between the edges');
  return (
    <div className="html-source rich-raw-code">
      <CodeEditor
        value={core.replaceAll('\r\n', '\n')}
        language={props.language}
        indentation="spaces"
        chrome="minimal"
        extensions={FIELD_EXTENSIONS}
        onChange={(text: string) => props.onChange(withEdges(withLineEndings(text, { windows: windows.current }), edges.current))}
      />
    </div>
  );
}

// Each wrapped line hangs under its own text: a list item's continuation starts under its words, not its dash.
const hangingIndent = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = hangingDecorations(view);
    }
    update(update: ViewUpdate): void {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = hangingDecorations(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

const hangingLines = new Map<number, Decoration>();
function hangingLine(chars: number): Decoration {
  const known = hangingLines.get(chars);
  if (known !== undefined) {
    return known;
  }
  // Code is forced left to right, so the sides are physical. The line's own 16px inset is kept (richText.css).
  const made = Decoration.line({ attributes: { style: `padding-left: calc(16px + ${chars}ch); text-indent: -${chars}ch` } });
  hangingLines.set(chars, made);
  assert(hangingLines.size <= RAW_CODE_LIMITS.hangCharsMax + 1, 'One decoration per indent width');
  return made;
}

function hangingDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  let lines = 0;
  for (const { from, to } of view.visibleRanges) {
    for (let position = from; position <= to;) {
      const line = view.state.doc.lineAt(position);
      lines += 1;
      assert(lines <= RAW_CODE_LIMITS.linesPerPassMax, 'A viewport pass decorates a bounded number of lines');
      const chars = hangingIndentChars(line.text);
      if (chars > 0) {
        builder.add(line.from, line.from, hangingLine(chars));
      }
      position = line.to + 1;
    }
  }
  return builder.finish();
}

// Prose is long lines, so they wrap. The active line is marked only while the field is focused (richText.css).
const FIELD_EXTENSIONS: Extension = [EditorView.lineWrapping, highlightActiveLine(), hangingIndent];
