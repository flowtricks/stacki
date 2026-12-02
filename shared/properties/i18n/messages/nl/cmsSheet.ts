// Dutch `cmsSheet` strings. Held to English’s keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSheet';

export const messages = {
  'cmsSheet.desktopOnly': 'Spreadsheets worden opgehaald in Stacki Desktop. Open deze site daar om er een toe te voegen of te vernieuwen.',
  'cmsSheet.link.credentials': 'Haal de gebruikersnaam en het wachtwoord uit de link. Hier werken alleen openbare links.',
  'cmsSheet.link.empty': 'Plak een link naar een Google-spreadsheet of een CSV-bestand.',
  'cmsSheet.link.lookalike': 'Dat adres lijkt alleen maar op Google Sheets. Kopieer de link via Delen in Google Sheets.',
  'cmsSheet.link.notALink': 'Dat is geen volledig webadres. Controleer de link en plak hem opnieuw.',
  'cmsSheet.link.notASheet': 'Dat is een Google-link, maar niet naar een spreadsheet. Open de spreadsheet en kopieer de link.',
  'cmsSheet.link.notHttps': 'Hier werken alleen links met https://.',
  'cmsSheet.link.privateAddress': 'Die link wijst naar deze computer of een privénetwerk. Hier werken alleen openbare links.',
  'cmsSheet.link.tooLong': 'Die link is te lang. Kopieer hem opnieuw via Delen in Google Sheets.',
  'cmsSheet.link.unknownSheetLink': 'Stacki herkent deze Google Sheets-link niet. Kopieer hem via Delen in Google Sheets.',
  'cmsSheet.listing.notFetched': '{collection} is nog niet opgehaald op deze computer. Gebruik Vernieuwen.',
  'cmsSheet.menu.label': 'Spreadsheetopties',
  'cmsSheet.menu.openGoogle': 'Openen in Google Sheets',
  'cmsSheet.menu.openLink': 'Link openen',
  'cmsSheet.menu.replace': 'Link vervangen…',
  'cmsSheet.notASheet': '{collection} is geen spreadsheetbron die Stacki heeft toegevoegd.',
  'cmsSheet.problem.movedAway': 'Die link stuurt Stacki naar een andere site, en Stacki volgt die niet.',
  'cmsSheet.problem.notFound': 'Google Sheets kan deze spreadsheet niet vinden. Controleer de link.',
  'cmsSheet.problem.notShared': 'Deze spreadsheet is niet gedeeld. Stel hem in op “Iedereen met de link” (lezer).',
  'cmsSheet.problem.webPage': 'Die link opent een webpagina, geen CSV-bestand.',
  'cmsSheet.refresh.desktopTip': 'Vernieuw deze spreadsheet in Stacki Desktop. De kopie die in je site is opgeslagen wordt getoond.',
  'cmsSheet.refresh.staleTag': 'Niet bijgewerkt',
  'cmsSheet.refresh.wait': 'Net vernieuwd. Probeer het over {seconds} s opnieuw.',
  'cmsSheet.refusal.addresses':
    'Sommige rijen in deze spreadsheet hebben geen paginaadres, of delen er een. Los dit op in de spreadsheet en laad hem daarna opnieuw.',
  'cmsSheet.refusal.columnsChanged': 'De kolommen van deze spreadsheet komen niet overeen. Laad hem opnieuw, of gebruik een spreadsheet met dezelfde kolommen.',
  'cmsSheet.refusal.unreadable': 'Deze spreadsheet kon niet als tabel worden gelezen.',
  'cmsSheet.replace.confirm': 'Link vervangen',
  'cmsSheet.replace.tip': 'De nieuwe link heeft dezelfde kolommen nodig, zodat je pagina’s de juiste waarden blijven tonen.',
  'cmsSheet.replace.title': 'De link voor {collection} vervangen',
  'cmsSheet.settings.columnsInSheet': 'De kolommen van deze collectie komen uit de spreadsheet. Wijzig ze daar en vernieuw daarna.',
  'cmsSheet.step.csvLink': 'CSV-bestand op {host}',
  'cmsSheet.step.firstTab': 'Eerste tabblad',
  'cmsSheet.step.googleSheet': 'Google-spreadsheet',
  'cmsSheet.step.link': 'Link', // same
  'cmsSheet.step.linkPlaceholder': 'Plak een Google Sheets- of CSV-link',
  'cmsSheet.step.linkTip':
    'Deel de spreadsheet met “Iedereen met de link” (lezer), of publiceer hem op het web, en plak dan de link. Elke openbare CSV-link werkt ook. Alleen openbare gegevens: geen inlog, geen sleutels.',
  'cmsSheet.step.load': 'Laden',
  'cmsSheet.step.loadAgain': 'Opnieuw laden',
  'cmsSheet.step.publishedSheet': 'Gepubliceerde Google-spreadsheet',
  'cmsSheet.step.snapshot': 'Een kopie in het project bewaren',
  'cmsSheet.step.snapshotTip':
    'Bewaart de rijen in {file}, zodat je site nog steeds wordt gebouwd als de spreadsheet niet bereikbaar is. Stacki werkt de kopie bij bij elke keer vernieuwen.',
  'cmsSheet.step.tab': 'Tabblad {tab}',
  'cmsSheet.step.tabTip': 'Om een ander tabblad te gebruiken, open je het in Google Sheets en kopieer je de link opnieuw.',
  'cmsSheet.undo.replace': 'Spreadsheetlink vervangen',
} as const satisfies CatalogOf<MessageKey>;
