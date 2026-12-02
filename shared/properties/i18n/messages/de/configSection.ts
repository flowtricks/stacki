// German `configSection` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSection';

export const messages = {
  'configSection.close': 'Schließen',
  'configSection.cluster.bodyLimits': 'Größenlimits für Anfragen',
  'configSection.cluster.browserTargets': 'Browser-Ziele',
  'configSection.cluster.buildOutput': 'Build-Ausgabe',
  'configSection.cluster.building': 'Build',
  'configSection.cluster.codeBlocks': 'Codeblöcke',
  'configSection.cluster.dependencies': 'Abhängigkeiten',
  'configSection.cluster.devServer': 'Dev-Server',
  'configSection.cluster.elsewhere': 'Auf anderen Bildschirmen festgelegt',
  'configSection.cluster.folders': 'Ordner',
  'configSection.cluster.layoutFit': 'Layout und Anpassung',
  'configSection.cluster.plugins': 'Plugins', // same
  'configSection.cluster.remoteImages': 'Externe Bilder',
  'configSection.done': 'Fertig',
  'configSection.inSection': 'In {section}', // same
  'configSection.more': 'Weitere Optionen',
  'configSection.pending': {
    one: '{count} Änderung zu prüfen',
    other: '{count} Änderungen zu prüfen',
  },
  'configSection.reset': 'Bereich zurücksetzen',
  'configSection.resetHelp': 'Setzt jede hier festgelegte Option auf den Astro-Standard zurück. Du prüfst die Änderung, bevor sie gespeichert wird.',
  'configSection.summary.code': '{label} im Code festgelegt',
  'configSection.summary.default': 'Standard',
  'configSection.summary.entries': {
    one: '{label}: {count} Eintrag',
    other: '{label}: {count} Einträge',
  },
  'configSection.summary.imageDomains': {
    one: 'Externe Bilder von {count} Website',
    other: 'Externe Bilder von {count} Websites',
  },
  'configSection.summary.listMore': '{first} +{count}', // same
  'configSection.summary.locales': {
    one: '{count} Sprache',
    other: '{count} Sprachen',
  },
  'configSection.summary.more': '+{count} weitere',
  'configSection.summary.off': '{label} aus',
  'configSection.summary.on': '{label} an',
  'configSection.summary.value': '{label}: {value}', // same
  'configSection.tooMany': 'Das sind mehr Änderungen, als ein Speichern aufnimmt. Drücke zuerst bei einigen auf Fertig, dann bei den übrigen.',
} as const satisfies CatalogOf<MessageKey>;
