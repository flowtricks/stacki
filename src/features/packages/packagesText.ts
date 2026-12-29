// The words for what the Packages host reports: errors, why changes are off, glossary descriptions, uses and
// warnings. Records over every code, so a new one is a compile error here until it has words.
import type {
  AdvisorySeverity,
  ChangeBlock,
  FailureReason,
  GlossaryId,
  JobKind,
  JobPhase,
  PackagesErrorCode,
  PackageUse,
  PackageWarning,
} from '../../../shared/properties/packages/packagesContract';
import type { PackageManager } from '../../../shared/properties/packageManager';
import type { MessageKey, Translator } from '../../lib/i18n/localeContext';

export const PACKAGES_ERROR_KEYS: Readonly<Record<PackagesErrorCode, MessageKey>> = {
  changed: 'packages.error.changed',
  invalid: 'packages.error.invalid',
  blocked: 'packages.error.blocked',
  'needs-permission': 'packages.error.needsPermission',
  busy: 'packages.error.busy',
  'package-files-changed': 'packages.error.packageFilesChanged',
  'not-found': 'packages.error.notFound',
  'in-use': 'packages.error.inUse',
  offline: 'packages.error.offline',
  registry: 'packages.error.registry',
  'consent-needed': 'packages.error.consentNeeded',
  'undo-gone': 'packages.error.undoGone',
  filesystem: 'packages.error.filesystem',
};

const BLOCK_KEYS: Readonly<Record<ChangeBlock, { readonly label: MessageKey; readonly help: MessageKey }>> = {
  'no-manifest': { label: 'packages.block.noManifest', help: 'packages.block.noManifestHelp' },
  'manifest-unreadable': { label: 'packages.block.manifestUnreadable', help: 'packages.block.manifestUnreadableHelp' },
  'other-manager': { label: 'packages.block.otherManager', help: 'packages.block.otherManagerHelp' },
  'no-lockfile': { label: 'packages.block.noLockfile', help: 'packages.block.noLockfileHelp' },
  'lock-conflict': { label: 'packages.block.lockConflict', help: 'packages.block.lockConflictHelp' },
  'lock-unreadable': { label: 'packages.block.lockUnreadable', help: 'packages.block.lockUnreadableHelp' },
  'lock-binary': { label: 'packages.block.lockBinary', help: 'packages.block.lockBinaryHelp' },
  workspace: { label: 'packages.block.workspace', help: 'packages.block.workspaceHelp' },
  'not-installed': { label: 'packages.block.notInstalled', help: 'packages.block.notInstalledHelp' },
  'tool-missing': { label: 'packages.block.toolMissing', help: 'packages.health.managerMissingHelp' },
  'tool-old': { label: 'packages.block.toolOld', help: 'packages.health.managerOldHelp' },
};

/** The words for a block. Only npm comes with Node.js: another manager that is missing has to be installed. */
export function blockKeys(block: ChangeBlock, manager: PackageManager): { readonly label: MessageKey; readonly help: MessageKey } {
  const keys = BLOCK_KEYS[block];
  return block === 'tool-missing' && manager !== 'npm' ? { label: keys.label, help: 'packages.health.managerMissingHelp' } : keys;
}

export const GLOSSARY_KEYS: Readonly<Record<GlossaryId, MessageKey>> = {
  astro: 'packages.glossary.astro',
  alpinejs: 'packages.glossary.alpinejs',
  astroCheck: 'packages.glossary.astroCheck',
  cloudflare: 'packages.glossary.cloudflare',
  db: 'packages.glossary.db',
  eslint: 'packages.glossary.eslint',
  markdoc: 'packages.glossary.markdoc',
  mdx: 'packages.glossary.mdx',
  netlify: 'packages.glossary.netlify',
  node: 'packages.glossary.node',
  partytown: 'packages.glossary.partytown',
  preact: 'packages.glossary.preact',
  prettier: 'packages.glossary.prettier',
  prettierAstro: 'packages.glossary.prettierAstro',
  react: 'packages.glossary.react',
  rss: 'packages.glossary.rss',
  sharp: 'packages.glossary.sharp',
  sitemap: 'packages.glossary.sitemap',
  solid: 'packages.glossary.solid',
  svelte: 'packages.glossary.svelte',
  tailwind: 'packages.glossary.tailwind',
  tailwindVite: 'packages.glossary.tailwindVite',
  typesNode: 'packages.glossary.typesNode',
  typescript: 'packages.glossary.typescript',
  vercel: 'packages.glossary.vercel',
  vue: 'packages.glossary.vue',
};

export const USE_KEYS: Readonly<Record<PackageUse, MessageKey>> = {
  astro: 'packages.use.astro',
  integration: 'packages.use.integration',
  adapter: 'packages.use.adapter',
  config: 'packages.use.config',
  code: 'packages.use.code',
  styles: 'packages.use.styles',
  scripts: 'packages.use.scripts',
};

export const PHASE_KEYS: Readonly<Record<JobPhase, MessageKey>> = {
  saving: 'packages.phase.saving',
  installing: 'packages.phase.installing',
  configuring: 'packages.phase.configuring',
  building: 'packages.phase.building',
  restoring: 'packages.phase.restoring',
  checking: 'packages.phase.checking',
};

export const JOB_KEYS: Readonly<Record<JobKind, MessageKey>> = {
  add: 'packages.job.add',
  update: 'packages.job.update',
  'update-many': 'packages.job.updateMany',
  remove: 'packages.job.remove',
  undo: 'packages.job.undo',
  redo: 'packages.job.redo',
  keep: 'packages.job.keep',
};

export const FAILURE_KEYS: Readonly<Record<FailureReason, MessageKey>> = {
  'install-failed': 'packages.failure.installFailed',
  'build-failed': 'packages.failure.buildFailed',
  'config-failed': 'packages.failure.configFailed',
  cancelled: 'packages.failure.cancelled',
  timeout: 'packages.failure.timeout',
  'save-failed': 'packages.failure.saveFailed',
};

export const SEVERITY_KEYS: Readonly<Record<AdvisorySeverity, MessageKey>> = {
  low: 'packages.severity.low',
  moderate: 'packages.severity.moderate',
  high: 'packages.severity.high',
  critical: 'packages.severity.critical',
};

export function warningText(translate: Translator, warning: PackageWarning): string {
  switch (warning.kind) {
    case 'not-installed':
      return translate('packages.warning.notInstalled');
    case 'mismatch':
      return translate('packages.warning.mismatch', { installed: warning.installed });
    case 'peer-missing':
      return translate('packages.warning.peerMissing', { peer: warning.peer, range: warning.range });
    case 'peer-mismatch':
      return translate('packages.warning.peerMismatch', { peer: warning.peer, range: warning.range, installed: warning.installed });
    case 'node':
      return translate('packages.warning.node', { range: warning.range });
    default: {
      const exhaustive: never = warning;
      return exhaustive;
    }
  }
}
