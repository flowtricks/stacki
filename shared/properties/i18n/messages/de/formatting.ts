// German `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.addAstroSupport': 'Astro-Unterstützung zu Prettier hinzufügen',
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
  'formatting.formatterFallback': 'Der Formatierer',
  'formatting.reason.astroSupport': 'Prettier braucht sein Astro-Plugin, um .astro-Dateien zu formatieren.',
  'formatting.reason.notInstalled': '{formatter} ist in diesem Projekt nicht installiert. Installiere es und versuche es dann erneut.',
  'formatting.reason.other': 'Dieses Projekt formatiert mit {formatter}, was Stacki noch nicht ausführen kann.',
  'formatting.reason.setting': 'Das Formatieren ist für dieses Projekt unter Einstellungen > Editor-Einstellungen ausgeschaltet.',
  'formatting.settings.formatter.info':
    'Formatiert Code mit dem in diesem Projekt installierten Formatierer und dessen eigenen Einstellungen. Tastenkürzel: {shortcut}.',
  'formatting.settings.formatter.label': 'Formatierer',
  'formatting.settings.saveFailed': 'Stacki konnte die Formatierer-Einstellung nicht speichern.',
  'formatting.settings.unreadable':
    'Die Formatierer-Einstellung des Projekts konnte nicht gelesen werden, daher gelten die Standardwerte. Eine Änderung hier ersetzt sie.',
} as const satisfies CatalogOf<MessageKey>;
