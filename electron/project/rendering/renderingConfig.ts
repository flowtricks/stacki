// What astro.config says about how pages are built (`output`, and whether an `adapter` is set), and the one edit
// the editor makes to it: adding an adapter, after the person has seen that change and confirmed it. Read as a
// syntax tree, never run (../astroConfig/configAst.ts); the edit is small insertions at parser positions
// (../astroConfig/configEdit.ts), read back, and refused when it cannot be confirmed.
import { assert } from '../../../shared/core/assert';
import { DEFAULT_PROJECT_RENDERING, type AdapterPackage, type ProjectOutput, type ProjectRendering } from '../../../shared/properties/pageRendering';
import { effectiveProperty, hasSpread, readConfigTree, settingOf } from '../astroConfig/configAst';
import { addProperties, applied, importInsertion, quoted, styleOf, type TextEdit } from '../astroConfig/configEdit';

/** The project's rendering from its config text; undefined text is a project with no config (Astro's defaults). */
export function readProjectRendering(configText: string | undefined): ProjectRendering {
  if (configText === undefined) {
    return DEFAULT_PROJECT_RENDERING;
  }
  const tree = readConfigTree(configText);
  const options = tree?.options;
  if (tree === undefined || options === undefined) {
    return { output: 'code', adapter: 'code' };
  }
  const adapter = effectiveProperty(tree, options, 'adapter');
  return { output: outputOf(settingOf(tree, options, 'output')), adapter: adapter.kind === 'unset' ? 'none' : adapter.kind === 'code' ? 'code' : 'present' };
}

function outputOf(setting: ReturnType<typeof settingOf>): ProjectOutput {
  switch (setting.kind) {
    case 'unset':
      return 'static';
    case 'code':
      return 'code';
    case 'value':
      // `hybrid` (Astro 4) builds pages once unless they say otherwise, as `static` does since Astro 5.
      if (setting.value === 'static' || setting.value === 'hybrid') {
        return 'static';
      }
      return setting.value === 'server' ? 'server' : 'code';
    default: {
      const exhaustive: never = setting;
      return exhaustive;
    }
  }
}

/**
 * The config with `import <binding> from '<package>'` and `adapter: <call>` added, or undefined when that cannot be
 * done with certainty: the config is built by code, an adapter is already set (or may be, by a spread), or the name
 * the import needs is taken. Nothing else in the config changes.
 */
export function addAdapter(text: string, adapter: AdapterPackage): string | undefined {
  const tree = readConfigTree(text);
  const options = tree?.options;
  if (tree === undefined || options === undefined || hasSpread(options) || effectiveProperty(tree, options, 'adapter').kind !== 'unset') {
    return undefined;
  }
  const style = styleOf(text);
  const existing = tree.imports.find((each) => each.module === adapter.packageName)?.local;
  if (existing === undefined && new RegExp(`\\b(?:const|let|var|function|class|import)\\s+${adapter.binding}\\b`).test(text)) {
    return undefined;
  }
  const binding = existing ?? adapter.binding;
  const call = binding + adapter.call.slice(adapter.binding.length);
  const edits: TextEdit[] = [addProperties(text, options, tree, [`adapter: ${call}`], style)];
  if (existing === undefined) {
    edits.push(importInsertion(tree, [`import ${adapter.binding} from ${quoted(adapter.packageName, style)}${style.semicolon}`], style));
  }
  const written = applied(text, edits);
  assert(written !== text, 'An added adapter changes the config');
  // The result must read back as a config with exactly this adapter set and imported.
  const after = readConfigTree(written);
  if (after?.options === undefined || effectiveProperty(after, after.options, 'adapter').kind !== 'property') {
    return undefined;
  }
  return after.imports.some((each) => each.module === adapter.packageName && each.local === binding) ? written : undefined;
}
