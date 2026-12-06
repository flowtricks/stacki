// English `lintBuild` strings: the source of truth for every key beginning `lintBuild.` (docs/i18n.md). Alphabetical.
// "Run when the site builds" in Settings → Audits (docs/lint-audits.md), its dry runs, and the toast when a build stopped
// because an audit set to Error is broken. Tool names, script names and commands are filled in, never translated.
import type { CatalogOf } from '../../../../core/i18n/catalog';

export const messages = {
  'lintBuild.done.lighthouseOff': 'Lighthouse CI script removed',
  'lintBuild.done.lighthouseOn': 'Lighthouse CI script added',
  'lintBuild.done.off': '{tool} no longer runs when the site builds',
  'lintBuild.done.on': '{tool} now runs when the site builds',
  'lintBuild.lighthouse.line':
    'Lighthouse CI needs a built site, a server and Chrome, which a host’s build usually lacks, so it never runs in the build. This adds a script your CI can run.',
  'lintBuild.lighthouse.locked': 'The {script} script already runs Lighthouse CI. Change it in package.json.',
  'lintBuild.lighthouse.on': 'Your CI can run:',
  'lintBuild.lighthouse.switch': 'Add a Lighthouse CI script for your CI',
  'lintBuild.lighthouse.title': 'Script for your CI',
  'lintBuild.line': 'Stops the build when an audit set to Error is broken. Warnings are shown but do not stop it.',
  'lintBuild.locked': '{tool} runs through the {script} script, which may do more than this. Change it in package.json.',
  'lintBuild.lockedDirect': 'The build script runs {tool} itself. Change it in package.json.',
  'lintBuild.manual.addScript': 'Add this to "scripts" in package.json:',
  'lintBuild.manual.complex': 'Your build script is more than commands joined by &&, so Stacki will not change it. Add {tool} yourself.',
  'lintBuild.manual.noBuild': 'package.json has no build script, so there is nothing to add {tool} to.',
  'lintBuild.manual.runFirst': 'Then start the build script with this, followed by &&:',
  'lintBuild.on': 'The build runs this first:',
  'lintBuild.onDirect': 'The build script runs {tool} itself.',
  'lintBuild.onPrebuild': 'npm runs {tool} before every build, from the prebuild script. Change it in package.json.',
  'lintBuild.openAudits': 'Open Audits',
  'lintBuild.partly.preScript': 'Only the prebuild script runs {tool}, and {manager} skips pre scripts. Turn this on to run it in the build itself.',
  'lintBuild.partly.scriptMissing': 'The build runs the {script} script, but package.json has no such script. Turn this on to add it.',
  'lintBuild.plan.kept.changed': 'The {script} script stays: it was changed after Stacki added it.',
  'lintBuild.plan.kept.used': 'The {script} script stays: another script still runs it.',
  'lintBuild.plan.lighthouseOffTitle': 'Remove the Lighthouse CI script',
  'lintBuild.plan.lighthouseOnTitle': 'Add a Lighthouse CI script',
  'lintBuild.plan.lighthouseSummary': 'Only the scripts in package.json change. Nothing runs it until your CI does.',
  'lintBuild.plan.off': 'Turn off',
  'lintBuild.plan.offSummary': 'The build script goes back to what it was, and the scripts Stacki added are removed.',
  'lintBuild.plan.offTitle': 'Stop running {tool} when the site builds',
  'lintBuild.plan.on': 'Turn on',
  'lintBuild.plan.onSummary': 'Only the scripts in package.json change. A build stops when an audit set to Error is broken.',
  'lintBuild.plan.onTitle': 'Run {tool} when the site builds',
  'lintBuild.stopped': {
    one: 'The build stopped: {count} audit set to Error is broken. {findings}',
    other: 'The build stopped: {count} audits set to Error are broken. {findings}',
  },
  'lintBuild.stoppedMore': { one: 'and {count} more', other: 'and {count} more' },
  'lintBuild.switch': 'Run {tool} when the site builds',
  'lintBuild.title': 'Run when the site builds',
  'lintBuild.unavailable.configError': 'Fix {tool}’s config first.',
  'lintBuild.unavailable.noConfig': 'Add audits to {tool} first.',
  'lintBuild.unavailable.noPackageJson': 'This project has no package.json to add the step to.',
  'lintBuild.unavailable.notInstalled': 'Install {tool} first.',
} as const satisfies CatalogOf<`lintBuild.${string}`>;

export type MessageKey = keyof typeof messages;
