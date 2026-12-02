import CodeWindow from '../../../vendor/stacki/src/features/code/CodeWindow';
import { codeChipTextOf, useCodeChips } from '../../../vendor/stacki/src/features/style/codeChips/CodeChips';
import type { useCodeWindow } from './useCodeWindow';

export function CodePopup({ editor }: { readonly editor: ReturnType<typeof useCodeWindow> }) {
  const current = editor.current;
  // A `<style>` node's window draws the CSS chips, as Desktop's code window does (CodeWindowHost); a script none.
  const codeChips = useCodeChips(codeChipTextOf(current?.language));
  if (!current?.title || !current.language) {
    return null;
  }
  return (
    <CodeWindow
      title={current.title}
      language={current.language}
      indentation={current.indentation}
      value={current.value}
      editorKey={editor.key}
      revealLine={1}
      extensions={codeChips.extension}
      overlay={codeChips.overlay}
      onChange={editor.change}
      onClose={editor.close}
    />
  );
}
