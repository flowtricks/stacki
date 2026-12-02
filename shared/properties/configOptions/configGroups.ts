// The Config screen's groups, in the order Astro's configuration reference presents them, each with its words and
// icon. Options without curated words land in "More options", by their raw key, so nothing the installed Astro
// accepts is hidden. Icons are named here and drawn by the screen from the Central set (src/ui/central).
import type { MessageKey } from '../i18n/messageRef';

export const CONFIG_GROUPS = ['site', 'build', 'server', 'images', 'markdown', 'i18n', 'prefetch', 'security', 'env', 'experimental', 'vite', 'more'] as const;
export type ConfigGroupId = (typeof CONFIG_GROUPS)[number];

/** The Central icons the screen draws for its groups and rows (src/features/configOptions/configIcons.ts). */
export const CONFIG_ICONS = [
  'globe',
  'folder',
  'link',
  'box',
  'server',
  'lock',
  'image',
  'markdown',
  'bubbleText',
  'gauge',
  'variables',
  'sparkle',
  'code',
  'more',
  'layers',
  'arrowRight',
  'plug',
  'eye',
  'terminal',
  'devices',
  'textSize',
  'shieldSearch',
  'scale',
  'clock',
] as const;
export type ConfigIcon = (typeof CONFIG_ICONS)[number];

export interface GroupWords {
  readonly label: MessageKey;
  readonly help: MessageKey;
  readonly icon: ConfigIcon;
}

export const CONFIG_GROUP_WORDS: Readonly<Record<ConfigGroupId, GroupWords>> = {
  site: { label: 'config.group.site', help: 'config.group.siteHelp', icon: 'globe' },
  build: { label: 'config.group.build', help: 'config.group.buildHelp', icon: 'box' },
  server: { label: 'config.group.server', help: 'config.group.serverHelp', icon: 'server' },
  images: { label: 'config.group.images', help: 'config.group.imagesHelp', icon: 'image' },
  markdown: { label: 'config.group.markdown', help: 'config.group.markdownHelp', icon: 'markdown' },
  i18n: { label: 'config.group.i18n', help: 'config.group.i18nHelp', icon: 'bubbleText' },
  prefetch: { label: 'config.group.prefetch', help: 'config.group.prefetchHelp', icon: 'gauge' },
  security: { label: 'config.group.security', help: 'config.group.securityHelp', icon: 'lock' },
  env: { label: 'config.group.env', help: 'config.group.envHelp', icon: 'variables' },
  experimental: { label: 'config.group.experimental', help: 'config.group.experimentalHelp', icon: 'sparkle' },
  vite: { label: 'config.group.vite', help: 'config.group.viteHelp', icon: 'code' },
  more: { label: 'config.group.more', help: 'config.group.moreHelp', icon: 'more' },
};

/** Groups shown folded until opened: flags that may change or go away, and the long tail. */
export const FOLDED_GROUPS: readonly ConfigGroupId[] = ['experimental', 'more'];

/** The group an uncurated option of Astro's schema belongs to, by its first key. */
export function groupOfUncurated(path: string): ConfigGroupId {
  return path.startsWith('experimental.') ? 'experimental' : 'more';
}
