// The shapes of a project's formatting that the IPC contract names (shared/ipc/formattingChannels.ts), with no code:
// Studio vendors the channel list, and keeping these apart keeps detection, style reading and the reply parsers, which
// only Desktop runs, out of its release (docs/formatting.md, "Studio").

import type { FormatterId } from './formatterRegistry';

/** Formatters Stacki does not run but recognises, so it never reformats their projects with another tool. */
export const OTHER_FORMATTERS = ['dprint', 'deno'] as const;
export type OtherFormatter = (typeof OTHER_FORMATTERS)[number];

export type DetectionSource = 'config' | 'manifest';

export type FormatterDetection =
  | { readonly kind: 'formatter'; readonly id: FormatterId; readonly source: DetectionSource; readonly file: string }
  | { readonly kind: 'other'; readonly name: OtherFormatter; readonly file: string }
  | { readonly kind: 'none' };

/** Why a project formats with nothing, for the tooltip that says so. */
export type NoFormatterReason = 'setting' | 'other' | 'nothing' | 'not-installed';

export type ResolvedFormatter =
  | { readonly kind: 'formatter'; readonly id: FormatterId; readonly packageName: string; readonly version: string }
  | { readonly kind: 'none'; readonly reason: NoFormatterReason; readonly id?: FormatterId; readonly other?: OtherFormatter };

/** With Prettier, whether it formats `.astro`: `ready` when prettier-plugin-astro is installed and in the config. */
export type PrettierAstroState = 'ready' | 'not-installed' | 'not-configured';
