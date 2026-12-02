// The content config's text for a sheet source: the collection declared with Stacki's sheetLoader({ … }) call (the
// shared engine in csvConfigPatch.ts writes it, imports included), and the link in that call replaced. The config is
// parsed, never run; every edit is a span the parser found, so the rest of the file comes back byte for byte. A
// config Stacki cannot follow is refused as `config-code`, never guessed at.
import ts from 'typescript';

import { err, ok, type Result } from '../../../../shared/core/result';
import { SOURCE_LOADER_FILES } from '../../../../shared/properties/cmsSources/sourceKinds';
import type { SheetSourceOptions } from './sheetListing';
import { applyEdits, locate, propertyName } from '../../astroSchemaSyntax';
import { stringText, type ConfigRefusal, type LoaderCall } from '../csvConfigPatch';

/** The loader function's name in the generated file and in the config. */
export const SHEET_LOADER_FUNCTION = 'sheetLoader';

/** The sheetLoader({ url, idColumn, … }) call for a source; options at their defaults are left out. */
export function sheetLoaderCall(options: Omit<SheetSourceOptions, 'kind'>): LoaderCall {
  return {
    name: SHEET_LOADER_FUNCTION,
    loaderFile: SOURCE_LOADER_FILES['sheet-link'],
    argumentsText: (quote) => {
      const parts = [`url: ${stringText(options.url, quote)}`, `idColumn: ${stringText(options.idColumn, quote)}`];
      if (options.delimiter !== 'comma') {
        parts.push(`delimiter: ${stringText(options.delimiter, quote)}`);
      }
      if (options.header === 'none') {
        parts.push(`header: ${stringText('none', quote)}`);
      }
      if (options.snapshot !== undefined) {
        parts.push(`snapshot: ${stringText(options.snapshot, quote)}`);
      }
      return `{ ${parts.join(', ')} }`;
    },
  };
}

/** The config with the collection's sheetLoader `url` set to `url`; only that string literal changes. */
export function replaceSheetUrl(source: string, collection: string, url: string): Result<string, ConfigRefusal> {
  const located = locate(source, collection);
  if (!located.ok) {
    return err('config-code');
  }
  const { call, file } = located.value;
  const options = sheetLoaderOptions(call);
  const property = options?.properties.find((each) => propertyName(each) === 'url');
  if (property === undefined || !ts.isPropertyAssignment(property) || !ts.isStringLiteralLike(property.initializer)) {
    return err('config-code');
  }
  const literal = property.initializer;
  const quote = file.text.charAt(literal.getStart(file)) === '"' ? '"' : "'";
  return ok(applyEdits(source, [{ start: literal.getStart(file), end: literal.getEnd(), text: stringText(url, quote) }]));
}

// The options object of a defineCollection({ loader: sheetLoader({ … }) }) call.
function sheetLoaderOptions(call: ts.CallExpression | undefined): ts.ObjectLiteralExpression | undefined {
  const definition = call?.arguments[0];
  if (definition === undefined || !ts.isObjectLiteralExpression(definition)) {
    return undefined;
  }
  const loader = definition.properties.find((property) => propertyName(property) === 'loader');
  if (loader === undefined || !ts.isPropertyAssignment(loader) || !ts.isCallExpression(loader.initializer)) {
    return undefined;
  }
  const callee = loader.initializer.expression;
  const first = loader.initializer.arguments[0];
  if (!ts.isIdentifier(callee) || callee.text !== SHEET_LOADER_FUNCTION || first === undefined || !ts.isObjectLiteralExpression(first)) {
    return undefined;
  }
  return first;
}
