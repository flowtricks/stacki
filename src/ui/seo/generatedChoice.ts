// Which generated result an editor shows, and the quiet tag that says where it came from. Pure, so the choice
// is testable without a screen. The best there is is shown unless the person picked another; a last build is
// shown on its own only when nothing else can be, and its tag always says how old it is.
import type { GeneratedReply, GeneratedResult } from '../../../shared/properties/seo/seoGenerated';
import type { Formatters } from '../../../shared/core/i18n/format';
import type { Translator } from '../../lib/i18n/localeContext';
import { assert } from '../../../shared/core/assert';

/**
 * `result`: what the host found (the running preview, settings, a build). `preview`: the editor's own list worked
 * out from the project (the sitemap's pages). `last-build`: the output folder's copy from an earlier build.
 */
export type ResultChoice = 'result' | 'preview' | 'last-build';

/** What can be shown, best first. A last build comes last: it is as old as that build. */
export function choicesOf(reply: GeneratedReply, editor: { readonly preview: boolean }): readonly ResultChoice[] {
  const choices: ResultChoice[] = [];
  if (reply.result !== undefined) {
    choices.push('result');
  }
  if (editor.preview) {
    choices.push('preview');
  }
  if (reply.lastBuild !== undefined) {
    choices.push('last-build');
  }
  return choices;
}

/** What is shown: what the person picked while it is there, else the best there is; undefined when nothing is. */
export function effectiveChoice(reply: GeneratedReply, editor: { readonly preview: boolean }, picked: ResultChoice | undefined): ResultChoice | undefined {
  const choices = choicesOf(reply, editor);
  return picked !== undefined && choices.includes(picked) ? picked : choices[0];
}

export function resultOf(reply: GeneratedReply, choice: ResultChoice | undefined): GeneratedResult | undefined {
  switch (choice) {
    case 'result':
      return reply.result;
    case 'last-build':
      return reply.lastBuild;
    case 'preview':
    case undefined:
      return undefined;
    default: {
      const exhaustive: never = choice;
      return exhaustive;
    }
  }
}

/** What a tag says the shown list is; the pill draws a tick for a build's own result. */
export type OriginKind = 'live' | 'preview' | 'approximate' | 'built' | 'last-build';

export interface OriginTag {
  readonly kind: OriginKind;
  readonly label: string;
  readonly tip: string;
  /** Approximate results wear a tone of their own. */
  readonly tone: 'plain' | 'warn';
}

/** Under a minute, a build is "just now": the language's own "now" reads as a clock, not as an age. */
const JUST_NOW_MS = 60_000;

/** The tag for a result: Live, Preview, Approximate, Built result with its age, or Last build with its age. */
export function originTag(
  translate: Translator,
  format: Pick<Formatters, 'formatRelativeTime'>,
  result: GeneratedResult,
  target: 'robots' | 'sitemap',
  nowMs: number,
): OriginTag {
  assert(Number.isFinite(nowMs), 'originTag: now is a time');
  if (result.accuracy === 'approximate') {
    return { kind: 'approximate', label: translate('seo.generated.approximate'), tip: translate('seo.generated.approximateHelp'), tone: 'warn' };
  }
  switch (result.origin) {
    case 'served':
      return { kind: 'live', label: translate('seo.generated.live'), tip: translate('seo.generated.liveHelp'), tone: 'plain' };
    case 'preview':
      return {
        kind: 'preview',
        label: translate('seo.generated.preview'),
        tip: translate(target === 'sitemap' ? 'seo.generated.previewHelp' : 'seo.generated.previewSettingsHelp'),
        tone: 'plain',
      };
    case 'built': {
      const madeAtMs = result.madeAtMs;
      const label =
        madeAtMs === undefined || nowMs - madeAtMs < JUST_NOW_MS
          ? translate('seo.generated.builtJustNow')
          : translate('seo.generated.builtAge', { age: format.formatRelativeTime(madeAtMs, nowMs) });
      return { kind: 'built', label, tip: translate('seo.generated.builtHelp'), tone: 'plain' };
    }
    case 'last-build': {
      const age = result.madeAtMs === undefined ? undefined : format.formatRelativeTime(result.madeAtMs, nowMs);
      return {
        kind: 'last-build',
        label: age === undefined ? translate('seo.generated.lastBuild') : translate('seo.generated.lastBuildAge', { age }),
        tip: translate('seo.generated.lastBuildHelp'),
        tone: 'plain',
      };
    }
    default: {
      const exhaustive: never = result.origin;
      return exhaustive;
    }
  }
}

/** The text of every file of a result, for the raw view: each file under its path when there are several. */
export function rawText(result: GeneratedResult): string {
  const [only] = result.files;
  if (result.files.length === 1 && only !== undefined) {
    return only.text;
  }
  return result.files.map((file) => `<!-- ${file.path} -->\n${file.text}`).join('\n\n');
}
