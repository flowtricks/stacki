// Dutch `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.addAstroSupport': 'Astro-ondersteuning aan Prettier toevoegen',
  'formatting.astro.added': 'Prettier formatteert nu .astro-bestanden.',
  'formatting.astro.adding': 'Astro-ondersteuning wordt aan Prettier toegevoegd…',
  'formatting.astro.copy': 'Regels kopiëren',
  'formatting.astro.failed': 'Stacki kon geen Astro-ondersteuning aan Prettier toevoegen.',
  'formatting.astro.failedDetail': 'Stacki kon geen Astro-ondersteuning aan Prettier toevoegen: {detail}',
  'formatting.astro.manualBody':
    'Deze Prettier-configuratie is als code geschreven, dus Stacki laat die aan jou over. Voeg deze regels toe en formatteer opnieuw.',
  'formatting.astro.manualTitle': 'Voeg deze regels toe aan {file}',
  'formatting.choice.none': 'Geen formatter',
  'formatting.choice.notInstalled': 'Niet geïnstalleerd in dit project',
  'formatting.choice.project': 'Uit dit project',
  'formatting.choice.projectDetected': 'Uit dit project ({formatter})',
  'formatting.choice.projectNothing': 'Uit dit project (geen gevonden)',
  'formatting.create.label': 'Formatter', // same
  'formatting.formatterFallback': 'De formatter',
  'formatting.reason.astroSupport': 'Prettier heeft zijn Astro-plug-in nodig om .astro-bestanden te formatteren.',
  'formatting.reason.notInstalled': '{formatter} is niet geïnstalleerd in dit project. Installeer het en probeer het opnieuw.',
  'formatting.reason.other': 'Dit project formatteert met {formatter}, wat Stacki nog niet kan uitvoeren.',
  'formatting.reason.setting': 'Formatteren is voor dit project uitgeschakeld in Instellingen > Editorinstellingen.',
  'formatting.settings.formatter.info':
    'Formatteert code met de formatter die in dit project is geïnstalleerd, met de eigen instellingen ervan. Sneltoets: {shortcut}.',
  'formatting.settings.formatter.label': 'Formatter', // same
  'formatting.settings.saveFailed': 'Stacki kon de formatterinstelling niet opslaan.',
  'formatting.settings.unreadable':
    'De formatterinstelling van het project kon niet worden gelezen, dus de standaardwaarden zijn actief. Een wijziging hier vervangt ze.',
} as const satisfies CatalogOf<MessageKey>;
