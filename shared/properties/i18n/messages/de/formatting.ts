// German `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.addAstroSupport': 'Astro-Unterstützung zu Prettier hinzufügen',
  'formatting.action.format': 'Formatieren',
  'formatting.action.formatWith': 'Mit {formatter} formatieren',
  'formatting.astro.added': 'Prettier formatiert jetzt .astro-Dateien.',
  'formatting.astro.adding': 'Astro-Unterstützung wird zu Prettier hinzugefügt …',
  'formatting.astro.copy': 'Zeilen kopieren',
  'formatting.astro.failed': 'Stacki konnte Prettier keine Astro-Unterstützung hinzufügen.',
  'formatting.astro.failedDetail': 'Stacki konnte Prettier keine Astro-Unterstützung hinzufügen: {detail}',
  'formatting.astro.manualBody':
    'Diese Prettier-Konfiguration ist als Code geschrieben, daher überlässt Stacki sie dir. Füge diese Zeilen hinzu und formatiere dann erneut.',
  'formatting.astro.manualTitle': 'Füge diese Zeilen zu {file} hinzu',
  'formatting.choice.none': 'Kein Formatierer',
  'formatting.choice.notInstalled': 'In diesem Projekt nicht installiert',
  'formatting.choice.project': 'Aus diesem Projekt',
  'formatting.choice.projectDetected': 'Aus diesem Projekt ({formatter})',
  'formatting.choice.projectNothing': 'Aus diesem Projekt (keiner gefunden)',
  'formatting.create.label': 'Formatierer',
  'formatting.error.busy': 'Eine andere Formatierung läuft noch. Versuche es gleich noch einmal.',
  'formatting.error.failed': '{formatter} konnte diesen Code nicht formatieren.',
  'formatting.error.failedDetail': '{formatter} konnte diesen Code nicht formatieren: {detail}',
  'formatting.error.nodeMissing': 'Node.js wurde nicht gefunden, daher konnte der Formatierer nicht laufen.',
  'formatting.error.outputInvalid': '{formatter} hat etwas zurückgegeben, das kein Code ist. Es wurde nichts geändert.',
  'formatting.error.outputTooLarge': '{formatter} hat mehr Text zurückgegeben, als Stacki annimmt. Es wurde nichts geändert.',
  'formatting.error.timeout': '{formatter} hat länger als 10 Sekunden gebraucht und wurde gestoppt.',
  'formatting.formatterFallback': 'Der Formatierer',
  'formatting.reason.astroSupport': 'Prettier braucht sein Astro-Plugin, um .astro-Dateien zu formatieren.',
  'formatting.reason.failedInfo': 'Stacki konnte den Formatierer dieses Projekts nicht lesen.',
  'formatting.reason.noProject': 'Öffne ein Projekt, um seinen Code zu formatieren.',
  'formatting.reason.nothing': 'Dieses Projekt hat keinen Formatierer. Wähle einen unter Einstellungen > Editor-Einstellungen.',
  'formatting.reason.notInstalled': '{formatter} ist in diesem Projekt nicht installiert. Installiere es und versuche es dann erneut.',
  'formatting.reason.other': 'Dieses Projekt formatiert mit {formatter}, was Stacki noch nicht ausführen kann.',
  'formatting.reason.reading': 'Formatierer dieses Projekts wird geprüft …',
  'formatting.reason.setting': 'Das Formatieren ist für dieses Projekt unter Einstellungen > Editor-Einstellungen ausgeschaltet.',
  'formatting.reason.unhosted': 'Das Formatieren läuft in der Stacki-App, mit dem Formatierer des Projekts.',
  'formatting.reason.unsupported': '{formatter} formatiert keine {extension}-Dateien.',
  'formatting.reason.unsupportedFile': '{formatter} formatiert diesen Code nicht.',
  'formatting.settings.formatOnSave.info':
    'Formatiert eine Datei im Dateien-Editor bei jedem Speichern. Schlägt das Formatieren fehl, wird die Datei so gespeichert, wie sie getippt wurde.',
  'formatting.settings.formatOnSave.label': 'Beim Speichern formatieren',
  'formatting.settings.formatter.info':
    'Formatiert Code mit dem in diesem Projekt installierten Formatierer und dessen eigenen Einstellungen. Tastenkürzel: {shortcut}.',
  'formatting.settings.formatter.label': 'Formatierer',
  'formatting.settings.noProject': 'Öffne ein Projekt, um seinen Formatierer zu wählen.',
  'formatting.settings.saveFailed': 'Stacki konnte die Formatierer-Einstellung nicht speichern.',
  'formatting.settings.unreadable':
    'Die Formatierer-Einstellung des Projekts konnte nicht gelesen werden, daher gelten die Standardwerte. Eine Änderung hier ersetzt sie.',
} as const satisfies CatalogOf<MessageKey>;
