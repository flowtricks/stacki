// Dutch `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.addAstroSupport': 'Astro-ondersteuning aan Prettier toevoegen',
  'formatting.action.format': 'Formatteren',
  'formatting.action.formatWith': 'Formatteren met {formatter}',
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
  'formatting.create.label': 'Formatter',
  'formatting.error.busy': 'Er loopt nog een andere formattering. Probeer het zo opnieuw.',
  'formatting.error.failed': '{formatter} kon deze code niet formatteren.',
  'formatting.error.failedDetail': '{formatter} kon deze code niet formatteren: {detail}',
  'formatting.error.nodeMissing': 'Node.js is niet gevonden, dus de formatter kon niet draaien.',
  'formatting.error.outputInvalid': '{formatter} gaf iets terug dat geen code is, dus er is niets gewijzigd.',
  'formatting.error.outputTooLarge': '{formatter} gaf meer tekst terug dan Stacki accepteert, dus er is niets gewijzigd.',
  'formatting.error.timeout': '{formatter} deed er langer dan 10 seconden over en is gestopt.',
  'formatting.formatterFallback': 'De formatter',
  'formatting.reason.astroSupport': 'Prettier heeft zijn Astro-plug-in nodig om .astro-bestanden te formatteren.',
  'formatting.reason.failedInfo': 'Stacki kon de formatter van dit project niet lezen.',
  'formatting.reason.noProject': 'Open een project om de code ervan te formatteren.',
  'formatting.reason.nothing': 'Dit project heeft geen formatter. Kies er een in Instellingen > Editorinstellingen.',
  'formatting.reason.notInstalled': '{formatter} is niet geïnstalleerd in dit project. Installeer het en probeer het opnieuw.',
  'formatting.reason.other': 'Dit project formatteert met {formatter}, wat Stacki nog niet kan uitvoeren.',
  'formatting.reason.reading': 'De formatter van dit project wordt gecontroleerd…',
  'formatting.reason.setting': 'Formatteren is voor dit project uitgeschakeld in Instellingen > Editorinstellingen.',
  'formatting.reason.unhosted': 'Formatteren draait in de Stacki-app, met de eigen formatter van het project.',
  'formatting.reason.unsupported': '{formatter} formatteert geen {extension}-bestanden.',
  'formatting.reason.unsupportedFile': '{formatter} formatteert deze code niet.',
  'formatting.settings.formatOnSave.info':
    'Formatteert een bestand in de bestandseditor bij elke keer opslaan. Als formatteren mislukt, wordt het bestand opgeslagen zoals getypt.',
  'formatting.settings.formatOnSave.label': 'Formatteren bij opslaan',
  'formatting.settings.formatter.info':
    'Formatteert code met de formatter die in dit project is geïnstalleerd, met de eigen instellingen ervan. Sneltoets: {shortcut}.',
  'formatting.settings.formatter.label': 'Formatter',
  'formatting.settings.noProject': 'Open een project om de formatter te kiezen.',
  'formatting.settings.saveFailed': 'Stacki kon de formatterinstelling niet opslaan.',
  'formatting.settings.unreadable':
    'De formatterinstelling van het project kon niet worden gelezen, dus de standaardwaarden zijn actief. Een wijziging hier vervangt ze.',
} as const satisfies CatalogOf<MessageKey>;
