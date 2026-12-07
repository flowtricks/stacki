// Key edits of a JSON, YAML or package.json config for the lint audits (docs/lint-audits.md, "Changing audits"),
// through the app's in-place editors (electron/content/formats): only the span of each changed value is rewritten, so
// key order, indentation, comments (YAML) and every key Stacki did not touch stay byte for byte. It lives in this
// layer because the editors are in `content`, which `project` may not import; the handler hands it to the service.
import { assert } from '../../../shared/core/assert';
import type { LintDataFormat } from '../../../shared/properties/lintAudits/lintAuditsTypes';
import type { LintDataEdit } from '../../../shared/properties/lintAudits/lintRulePlan';
import * as jsonText from '../../content/formats/json';
import * as yamlText from '../../content/formats/yaml';

/** Applies key edits to a config's text. `prefix` is package.json's key for the tool (`["stylelint"]`), else empty. */
export function editLintConfigText(text: string, format: LintDataFormat, prefix: readonly string[], edits: readonly LintDataEdit[]): string {
  assert(edits.length > 0, 'editLintConfigText: a change edits something');
  // Oxlint's configs (JSON with comments, a Vite+ lint block) go through the project's literal editor, never here.
  assert(format !== 'jsonc', 'editLintConfigText: .oxlintrc.json is edited by oxlintLiteralConfig.ts');
  assert(format !== 'vite-lint', 'editLintConfigText: a Vite+ lint block is edited by oxlintLiteralConfig.ts');
  if (format === 'yaml') {
    return yamlText.applyEdits(
      text,
      edits.map((edit) => ({ path: [...prefix, ...edit.path], value: 'remove' in edit ? yamlText.DELETE : edit.value })),
    );
  }
  return jsonText.applyEdits(
    text,
    edits.map((edit) => ({ path: [...prefix, ...edit.path], value: 'remove' in edit ? jsonText.DELETE : edit.value })),
  );
}
