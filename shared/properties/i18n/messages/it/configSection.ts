// Italian `configSection` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSection';

export const messages = {
  'configSection.close': 'Chiudi',
  'configSection.cluster.bodyLimits': 'Limiti di dimensione delle richieste',
  'configSection.cluster.browserTargets': 'Browser di destinazione',
  'configSection.cluster.buildOutput': 'Output della build',
  'configSection.cluster.building': 'Build',
  'configSection.cluster.codeBlocks': 'Blocchi di codice',
  'configSection.cluster.dependencies': 'Dipendenze',
  'configSection.cluster.devServer': 'Server di sviluppo',
  'configSection.cluster.elsewhere': 'Impostato in altre schermate',
  'configSection.cluster.folders': 'Cartelle',
  'configSection.cluster.layoutFit': 'Layout e adattamento',
  'configSection.cluster.plugins': 'Plugin',
  'configSection.cluster.remoteImages': 'Immagini remote',
  'configSection.done': 'Fine',
  'configSection.inSection': 'In {section}', // same
  'configSection.more': 'Altre opzioni',
  'configSection.pending': {
    one: '{count} modifica da rivedere',
    other: '{count} modifiche da rivedere',
  },
  'configSection.reset': 'Reimposta sezione',
  'configSection.resetHelp': 'Riporta ogni opzione impostata qui al valore predefinito di Astro. Controlli la modifica prima che venga salvata.',
  'configSection.summary.code': '{label} impostato nel codice',
  'configSection.summary.default': 'Predefinito',
  'configSection.summary.entries': {
    one: '{label}: {count} voce',
    other: '{label}: {count} voci',
  },
  'configSection.summary.imageDomains': {
    one: 'Immagini remote da {count} sito',
    other: 'Immagini remote da {count} siti',
  },
  'configSection.summary.listMore': '{first} +{count}', // same
  'configSection.summary.locales': {
    one: '{count} lingua',
    other: '{count} lingue',
  },
  'configSection.summary.more': '+{count} altri',
  'configSection.summary.off': '{label} disattivato',
  'configSection.summary.on': '{label} attivato',
  'configSection.summary.value': '{label}: {value}', // same
  'configSection.tooMany': 'Sono più modifiche di quante ne accetti un salvataggio. Premi prima Fine per alcune, poi per le altre.',
} as const satisfies CatalogOf<MessageKey>;
