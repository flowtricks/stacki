// The parts of the status block an editor whose file is made by code shows, worked out in one place so both
// editors read alike: the pill saying what is shown (and switching versions), the one build button, and the `⋯`
// of quiet tools. The editor passes what only it knows: its own list's tag (the sitemap's pages) and the file
// that makes it.
import type { ReactNode } from 'react';
import type { Formatters } from '../../../shared/core/i18n/format';
import type { GeneratedReply } from '../../../shared/properties/seo/seoGenerated';
import type { Translator } from '../../lib/i18n/localeContext';
import type { SeoHost } from '../../lib/seoHost';
import { BuildButton } from './BuildButton';
import { buildStep } from './buildStep';
import { choicesOf, originTag, resultOf, type OriginTag, type ResultChoice } from './generatedChoice';
import { GeneratedMenu, generatedMenuEntries } from './GeneratedMenu';
import { GeneratedPill } from './GeneratedPill';
import type { GeneratedView } from './useGenerated';

export interface GeneratedHeaderInput {
  readonly translate: Translator;
  readonly format: Pick<Formatters, 'formatRelativeTime'>;
  readonly nowMs: number;
  readonly host: SeoHost;
  readonly target: 'robots' | 'sitemap';
  readonly generated: GeneratedView;
  readonly reply: GeneratedReply | undefined;
  /** The project file that makes it, for Open the code. */
  readonly maker: string | undefined;
  /** The editor's own list worked out from the project, when it has one. */
  readonly preview: OriginTag | undefined;
  readonly choice: ResultChoice | undefined;
  readonly onChoice: (choice: ResultChoice) => void;
}

export interface GeneratedHeader {
  readonly state: ReactNode;
  readonly step: ReactNode;
  readonly menu: ReactNode;
}

/** The tag for what is shown: a result's, or the editor's own list's; undefined when nothing is. */
export function shownTag(
  input: Pick<GeneratedHeaderInput, 'translate' | 'format' | 'nowMs' | 'target' | 'reply' | 'preview' | 'choice'>,
): OriginTag | undefined {
  const { reply, choice } = input;
  const result = reply === undefined ? undefined : resultOf(reply, choice);
  if (result !== undefined) {
    return originTag(input.translate, input.format, result, input.target, input.nowMs);
  }
  return choice === 'preview' ? input.preview : undefined;
}

export function generatedHeader(input: GeneratedHeaderInput): GeneratedHeader {
  const { translate, reply, generated } = input;
  const menu = <GeneratedMenu entries={generatedMenuEntries(translate, input)} />;
  if (reply === undefined) {
    // Before the first answer the editor's own list is shown (the sitemap's pages), and its pill says so.
    const preview = input.preview;
    return {
      state: preview === undefined ? undefined : <GeneratedPill tag={preview} versions={[]} choice="preview" built={undefined} onChoice={input.onChoice} />,
      step: undefined,
      menu,
    };
  }
  const tag = shownTag(input);
  const versions = choicesOf(reply, { preview: input.preview !== undefined }).map((value) => {
    const result = resultOf(reply, value);
    const label = result === undefined ? (input.preview?.label ?? '') : originTag(translate, input.format, result, input.target, input.nowMs).label;
    return { value, label };
  });
  const build = generated.build;
  const step = buildStep({
    buildable: reply.buildable && build !== undefined && reply.result?.origin !== 'served',
    building: generated.building,
    built: generated.built,
    needed: tag === undefined ? 'nothing' : tag.kind === 'approximate' ? 'estimate' : 'exact',
  });
  return {
    state:
      tag === undefined ? undefined : <GeneratedPill tag={tag} versions={versions} choice={input.choice} built={generated.built} onChoice={input.onChoice} />,
    step: step === undefined || build === undefined ? undefined : <BuildButton step={step} onBuild={build} />,
    menu,
  };
}
