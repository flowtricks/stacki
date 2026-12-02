// Dutch `configSection` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSection';

export const messages = {
  'configSection.close': 'Sluiten',
  'configSection.cluster.bodyLimits': 'Groottelimieten voor verzoeken',
  'configSection.cluster.browserTargets': 'Browserdoelen',
  'configSection.cluster.buildOutput': 'Build-uitvoer',
  'configSection.cluster.building': 'Build',
  'configSection.cluster.codeBlocks': 'Codeblokken',
  'configSection.cluster.dependencies': 'Afhankelijkheden',
  'configSection.cluster.devServer': 'Dev-server',
  'configSection.cluster.elsewhere': 'Op andere schermen ingesteld',
  'configSection.cluster.folders': 'Mappen',
  'configSection.cluster.layoutFit': 'Layout en pasvorm',
  'configSection.cluster.plugins': 'Plugins', // same
  'configSection.cluster.remoteImages': 'Externe afbeeldingen',
  'configSection.done': 'Klaar',
  'configSection.inSection': 'In {section}', // same
  'configSection.more': 'Meer opties',
  'configSection.pending': {
    one: '{count} wijziging om te bekijken',
    other: '{count} wijzigingen om te bekijken',
  },
  'configSection.reset': 'Sectie resetten',
  'configSection.resetHelp': 'Zet elke hier ingestelde optie terug op de standaard van Astro. Je bekijkt de wijziging voordat die wordt opgeslagen.',
  'configSection.summary.code': '{label} in code ingesteld',
  'configSection.summary.default': 'Standaard',
  'configSection.summary.entries': {
    one: '{label}: {count} item',
    other: '{label}: {count} items',
  },
  'configSection.summary.imageDomains': {
    one: 'Externe afbeeldingen van {count} site',
    other: 'Externe afbeeldingen van {count} sites',
  },
  'configSection.summary.listMore': '{first} +{count}', // same
  'configSection.summary.locales': {
    one: '{count} taal',
    other: '{count} talen',
  },
  'configSection.summary.more': '+{count} meer',
  'configSection.summary.off': '{label} uit',
  'configSection.summary.on': '{label} aan',
  'configSection.summary.value': '{label}: {value}', // same
  'configSection.tooMany': 'Dat zijn meer wijzigingen dan er in één keer opgeslagen kunnen worden. Druk eerst op Klaar voor een deel, dan voor de rest.',
} as const satisfies CatalogOf<MessageKey>;
