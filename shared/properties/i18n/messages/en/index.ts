// English: every namespace merged. Its keys define `MessageKey`, so every other locale is held to them by the compiler.
// Adding a namespace: create `en/<namespace>.ts`, import and spread it here, and do the same in the four other locale indexes
// (docs/i18n.md). The parity test fails if a namespace file is missing from an index.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import { messages as ai } from './ai';
import { messages as apps } from './apps';
import { messages as assets } from './assets';
import { messages as audits } from './audits';
import { messages as auditsUi } from './auditsUi';
import { messages as cms } from './cms';
import { messages as cmsBackend } from './cmsBackend';
import { messages as cmsConnections } from './cmsConnections';
import { messages as cmsFeed } from './cmsFeed';
import { messages as cmsGrid } from './cmsGrid';
import { messages as cmsRemote } from './cmsRemote';
import { messages as cmsRest } from './cmsRest';
import { messages as cmsSheet } from './cmsSheet';
import { messages as cmsSources } from './cmsSources';
import { messages as componentCanvas } from './componentCanvas';
import { messages as config } from './config';
import { messages as configContent } from './configContent';
import { messages as configExperimental } from './configExperimental';
import { messages as configSection } from './configSection';
import { messages as configServer } from './configServer';
import { messages as configSite } from './configSite';
import { messages as configVite } from './configVite';
import { messages as componentProps } from './componentProps';
import { messages as contentUi } from './contentUi';
import { messages as customAudits } from './customAudits';
import { messages as deepLink } from './deepLink';
import { messages as dialog } from './dialog';
import { messages as dictation } from './dictation';
import { messages as editor } from './editor';
import { messages as elements } from './elements';
import { messages as emdash } from './emdash';
import { messages as error } from './error';
import { messages as fontOrigins } from './fontOrigins';
import { messages as fonts } from './fonts';
import { messages as formatting } from './formatting';
import { messages as frontmatter } from './frontmatter';
import { messages as git } from './git';
import { messages as history } from './history';
import { messages as instructionsPanel } from './instructionsPanel';
import { messages as lintBuild } from './lintBuild';
import { messages as menu } from './menu';
import { messages as packages } from './packages';
import { messages as pages } from './pages';
import { messages as palette } from './palette';
import { messages as preview } from './preview';
import { messages as props } from './props';
import { messages as publish } from './publish';
import { messages as recovery } from './recovery';
import { messages as rail } from './rail';
import { messages as roles } from './roles';
import { messages as safeFetch } from './safeFetch';
import { messages as selectors } from './selectors';
import { messages as seo } from './seo';
import { messages as sitemapPanel } from './sitemapPanel';
import { messages as redirects } from './redirects';
import { messages as settings } from './settings';
import { messages as settingsSource } from './settingsSource';
import { messages as shell } from './shell';
import { messages as site } from './site';
import { messages as siteHosting } from './siteHosting';
import { messages as siteIntegrations } from './siteIntegrations';
import { messages as structure } from './structure';
import { messages as studio } from './studio';
import { messages as studioSetup } from './studioSetup';
import { messages as style } from './style';
import { messages as styleModel } from './styleModel';
import { messages as ui } from './ui';
import { messages as variables } from './variables';
import { messages as welcome } from './welcome';
import { messages as workspace } from './workspace';

export const messages = {
  ...ai,
  ...apps,
  ...assets,
  ...audits,
  ...auditsUi,
  ...cms,
  ...cmsBackend,
  ...cmsConnections,
  ...cmsFeed,
  ...cmsGrid,
  ...cmsRemote,
  ...cmsRest,
  ...cmsSheet,
  ...cmsSources,
  ...componentCanvas,
  ...config,
  ...configContent,
  ...configExperimental,
  ...configSection,
  ...configServer,
  ...configSite,
  ...configVite,
  ...componentProps,
  ...contentUi,
  ...customAudits,
  ...deepLink,
  ...dialog,
  ...dictation,
  ...editor,
  ...elements,
  ...emdash,
  ...error,
  ...fontOrigins,
  ...fonts,
  ...formatting,
  ...frontmatter,
  ...git,
  ...history,
  ...instructionsPanel,
  ...lintBuild,
  ...menu,
  ...packages,
  ...pages,
  ...palette,
  ...preview,
  ...props,
  ...publish,
  ...recovery,
  ...rail,
  ...roles,
  ...safeFetch,
  ...selectors,
  ...seo,
  ...sitemapPanel,
  ...redirects,
  ...settings,
  ...settingsSource,
  ...shell,
  ...site,
  ...siteHosting,
  ...siteIntegrations,
  ...structure,
  ...studio,
  ...studioSetup,
  ...style,
  ...styleModel,
  ...ui,
  ...variables,
  ...welcome,
  ...workspace,
} as const satisfies CatalogOf<string>;

export type MessageKey = keyof typeof messages;
