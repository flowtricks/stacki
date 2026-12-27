// "Comment out the line" (Ctrl+/) and "Comment out the selection" (Ctrl+Shift+/) in every code editor, on the person's
// own keys when Settings > Keyboard shortcuts gives them any. Which comment is written follows the place (commentSyntax.ts).
//
// The editor reads these keys itself rather than waiting for the document's translator (src/lib/shortcuts/shortcutKeys.ts):
// CodeMirror binds Ctrl+/ on its own and would answer it before the document hears it, even after the person moved it.
// The defaults go through CodeMirror's keymap, which finds `/` on keyboards that have it somewhere else.
import { toggleBlockComment, toggleComment } from '@codemirror/commands';
import { forceParsing } from '@codemirror/language';
import { Prec, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { chordOfPress } from '../../../shared/properties/editorShortcuts';
import { customShortcuts } from '../../lib/shortcuts/shortcutStore';

type CommentCommand = (view: EditorView) => boolean;

// The grammar reads a long file as it is scrolled to. The language at the selection is known once it has read that far.
const PARSE_MS_MAX = 200;

const commentLine: CommentCommand = (view) => {
  forceParsing(view, view.state.selection.main.to, PARSE_MS_MAX);
  return toggleComment(view);
};

// A language with only a line comment (YAML) comments the selected lines instead.
const commentBlock: CommentCommand = (view) => {
  forceParsing(view, view.state.selection.main.to, PARSE_MS_MAX);
  return toggleBlockComment(view) || toggleComment(view);
};

export function commentKeys(): Extension {
  return Prec.highest([
    EditorView.domEventHandlers({
      keydown: (event, view) => {
        const chord = event.isComposing ? undefined : chordOfPress(event);
        if (chord === undefined) {
          return false;
        }
        const custom = customShortcuts();
        if (chord === custom['code.commentLine']) {
          return commentLine(view);
        }
        return chord === custom['code.commentBlock'] && commentBlock(view);
      },
    }),
    keymap.of([
      // Moved: handled by doing nothing, or CodeMirror's own binding would still comment.
      { key: 'Mod-/', run: (view) => customShortcuts()['code.commentLine'] !== undefined || commentLine(view) },
      { key: 'Mod-Shift-/', run: (view) => customShortcuts()['code.commentBlock'] === undefined && commentBlock(view) },
    ]),
  ]);
}
