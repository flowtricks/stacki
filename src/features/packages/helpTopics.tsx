// The Packages screen's help: every idea that could confuse a designer (what a package is, integration or library,
// dependency or dev dependency, what "^" means, major or minor, the lockfile, the package manager, why an update can
// break a site, peer warnings, security and deprecation) has one plain sentence or two, shown by the Props panel's
// "?" (src/ui/HelpTip.tsx) wherever the idea appears. Strings live in the `packages.help.*` keys, in every language.
//
// Every control on the screen and in its windows carries either `data-help` (the topic its "?" explains) or
// `data-plain` (a reason, from PLAIN_REASONS, that its own words or icon already say what it does). The screen's test
// walks every control and fails when one has neither: help is not left to whoever adds the next button.
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import SharedHelpTip from '../../ui/HelpTip';

export const HELP_TOPICS = [
  'package',
  'integration',
  'design',
  'fonts',
  'tools',
  'other',
  'dependency',
  'range',
  'updateKinds',
  'updateRisk',
  'lockfile',
  'manager',
  'peer',
  'security',
  'deprecated',
  'installScripts',
  'undo',
  'downloads',
  'usedIn',
  'offline',
] as const;
export type HelpTopic = (typeof HELP_TOPICS)[number];

export const HELP_KEYS: Readonly<Record<HelpTopic, MessageKey>> = {
  package: 'packages.help.package',
  integration: 'packages.help.integration',
  design: 'packages.help.design',
  fonts: 'packages.help.fonts',
  tools: 'packages.help.tools',
  other: 'packages.help.other',
  dependency: 'packages.help.dependency',
  range: 'packages.help.range',
  updateKinds: 'packages.help.updateKinds',
  updateRisk: 'packages.help.updateRisk',
  lockfile: 'packages.help.lockfile',
  manager: 'packages.help.manager',
  peer: 'packages.help.peer',
  security: 'packages.help.security',
  deprecated: 'packages.help.deprecated',
  installScripts: 'packages.review.scriptsHelp',
  undo: 'packages.help.undo',
  downloads: 'packages.help.downloads',
  usedIn: 'packages.help.usedIn',
  offline: 'packages.help.offline',
};

/**
 * Why a control needs no "?": its label or icon already says everything it does. The screen's test accepts a control
 * marked with one of these reasons, and nothing else, in place of a help topic.
 */
export const PLAIN_REASONS = {
  close: 'Closes the window; the close icon and its name say so.',
  cancel: 'Cancel leaves without changing anything.',
  back: 'Back returns to the step before.',
  filter: 'A filter field narrows the list as you type; its placeholder says what it filters.',
  clear: 'Clears what was typed.',
  section: 'Opens or closes a group; the group has its own "?".',
  row: 'Opens the package’s details window, which explains everything shown.',
  result: 'Opens a search result’s facts before anything is added.',
  link: 'Opens a web page about the package in the browser.',
  file: 'Opens the file in the code window at the place it is used.',
  tab: 'Shows the files of one kind.',
  pick: 'Ticks a package to include in the update; the version change is shown beside it.',
  add: 'Add package opens the search; nothing is installed until you review it.',
  details: 'Shows the output of the change that is running.',
  stop: 'Stops the change that is running; everything is put back.',
  health: 'Opens the project’s health checks, each with its own explanation.',
  retry: 'Tries reading the project again.',
  copy: 'Copies the text shown.',
} as const satisfies Record<string, string>;
export type PlainReason = keyof typeof PLAIN_REASONS;

/** The attribute a control carries when it explains itself. */
export function plain(reason: PlainReason): { readonly 'data-plain': PlainReason } {
  return { 'data-plain': reason };
}

/** The attribute a control carries when a "?" beside it explains it. */
export function helped(topic: HelpTopic): { readonly 'data-help': HelpTopic } {
  return { 'data-help': topic };
}

/** The "?" for one topic, in the Props panel's style: hover or focus shows the sentence. */
export function PackagesHelp({ topic }: { readonly topic: HelpTopic }) {
  const translate = useTranslate();
  return (
    <span className="packages-help" data-help-tip={topic}>
      <SharedHelpTip text={translate(HELP_KEYS[topic])} />
    </span>
  );
}
