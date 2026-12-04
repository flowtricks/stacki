// Dutch `sitemapPanel` strings (the Sitemap panel). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/sitemapPanel';

export const messages = {
  'sitemapPanel.build.again': 'Opnieuw proberen',
  'sitemapPanel.build.failed': 'De laatste build is mislukt',
  'sitemapPanel.build.first': 'Sitemap bouwen',
  'sitemapPanel.build.help': 'Bouwt je site op de achtergrond om de exacte sitemap te tonen die hij publiceert. Je projectbestanden worden niet gewijzigd.',
  'sitemapPanel.code.show': 'Instelling als code tonen',
  'sitemapPanel.dialog.done': 'Klaar',
  'sitemapPanel.empty.build': 'Bouw je site één keer om precies te zien welke pagina’s je sitemap vermeldt.',
  'sitemapPanel.empty.building': 'Je pagina’s verschijnen hier zodra de build klaar is.',
  'sitemapPanel.empty.buildingTitle': 'Je sitemap wordt gebouwd',
  'sitemapPanel.empty.desktop': 'Je sitemap wordt gemaakt wanneer je site wordt gebouwd.',
  'sitemapPanel.empty.desktopNote': 'Bouwen in Stacki Desktop',
  'sitemapPanel.empty.nothing': 'Je sitemap verschijnt zodra je site is gebouwd of de preview draait.',
  'sitemapPanel.empty.preview': 'Je eigen code maakt deze sitemap. Start de preview om hem te zien.',
  'sitemapPanel.empty.title': 'Nog geen sitemap',
  'sitemapPanel.facts.justNow': 'zojuist',
  'sitemapPanel.file.title': '{name} bekijken',
  'sitemapPanel.help.current': 'Actueel: deze build komt overeen met je pagina’s en instellingen van nu.',
  'sitemapPanel.help.desktop':
    'Bouwen gebeurt op je computer en is dus beschikbaar in Stacki Desktop. Open dit project daar om het te bouwen en de sitemap te zien.',
  'sitemapPanel.help.earlier':
    'Eerdere build: de sitemap die je laatste build naliet. Hij komt mogelijk niet meer overeen met je pagina’s; bouw opnieuw om zeker te zijn.',
  'sitemapPanel.help.extra': 'Handmatig toegevoegde adressen: vermeld in je sitemap, hoewel geen enkele pagina van dit project ze maakt.',
  'sitemapPanel.help.listed': 'Elke pagina die je sitemap vermeldt, zodat zoekmachines hem kunnen vinden.',
  'sitemapPanel.help.live': 'Live: je draaiende preview heeft deze sitemap zojuist gemaakt.',
  'sitemapPanel.help.missing':
    'Pagina’s van je site die deze sitemap niet vermeldt. Elk noemt de reden in zijn tip; zoekmachines kunnen ze nog steeds via links vinden.',
  'sitemapPanel.help.paths': 'Pagina’s worden met hun naam getoond, met hun adres ernaast. Zet dit aan om alleen de adressen te tonen.',
  'sitemapPanel.help.robots': 'robots.txt vertelt zoekmachines waar je sitemap staat. Controleer of hij hiernaar verwijst.',
  'sitemapPanel.help.rules': 'Pagina’s en mappen die je sitemap weglaat. Verwijder er een om hem bij de volgende build weer te vermelden.',
  'sitemapPanel.help.server':
    'Bij elk bezoek gebouwd: een server maakt deze pagina wanneer iemand hem opent, in plaats van één keer wanneer je site wordt gebouwd.',
  'sitemapPanel.help.settings':
    'Kies welke pagina’s je sitemap vermeldt, voeg andere adressen toe en stel in hoe vaak pagina’s veranderen en hoe belangrijk ze zijn.',
  'sitemapPanel.help.sitemap':
    'Een sitemap vermeldt de pagina’s van je site zodat zoekmachines ze allemaal kunnen vinden. Hij wordt gemaakt wanneer je site wordt gebouwd.',
  'sitemapPanel.help.stale':
    'Verouderd: je hebt pagina’s of instellingen gewijzigd na deze build. Bouw opnieuw om de sitemap te zien die je site nu zou publiceren.',
  'sitemapPanel.menu.copy': 'Sitemapadres kopiëren',
  'sitemapPanel.menu.file': 'sitemap.xml bekijken',
  'sitemapPanel.menu.fileHelp': 'Het bestand precies zoals het is gebouwd, alleen-lezen.',
  'sitemapPanel.menu.paths': 'Alleen adressen tonen',
  'sitemapPanel.menu.robots': 'robots.txt controleren',
  'sitemapPanel.menu.settings': 'Sitemapinstellingen…',
  'sitemapPanel.options.title': 'Opties voor {name}',
  'sitemapPanel.row.actions': 'Acties voor {name}',
  'sitemapPanel.row.edit': 'Adres bewerken',
  'sitemapPanel.row.open': 'Tonen in Pagina’s',
  'sitemapPanel.row.openHelp': 'Opent {name} in het Pagina’s-paneel en op het canvas.',
  'sitemapPanel.row.options': 'Pagina-opties…',
  'sitemapPanel.row.optionsHelp': 'Wanneer hij het laatst veranderde, hoe vaak hij verandert en hoe belangrijk hij is.',
  'sitemapPanel.row.remove': 'Adres verwijderen',
  'sitemapPanel.search.clear': 'Zoekopdracht wissen',
  'sitemapPanel.search.none': 'Geen pagina’s komen overeen met “{query}”.',
  'sitemapPanel.settings.pages': 'Weggelaten pagina’s',
  'sitemapPanel.settings.title': 'Sitemapinstellingen',
  'sitemapPanel.source.code': 'Je code',
  'sitemapPanel.source.emdash': 'EmDash', // same
  'sitemapPanel.source.file': 'Een bestand',
  'sitemapPanel.state.current': 'Actueel',
  'sitemapPanel.state.earlier': 'Eerdere build',
  'sitemapPanel.state.live': 'Live', // same
  'sitemapPanel.state.stale': 'Verouderd',
  'sitemapPanel.tab.empty': 'Niets hier.',
  'sitemapPanel.tab.extra': 'Toegevoegd',
  'sitemapPanel.tab.listed': 'Vermeld',
  'sitemapPanel.tab.missing': 'Ontbrekend',
  'sitemapPanel.version.result': 'Nieuwste',
} as const satisfies CatalogOf<MessageKey>;
