// German `cmsSheet` strings. Held to English’s keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSheet';

export const messages = {
  'cmsSheet.desktopOnly': 'Tabellen werden in Stacki Desktop abgerufen. Öffne diese Website dort, um eine hinzuzufügen oder zu aktualisieren.',
  'cmsSheet.link.credentials': 'Entferne Benutzername und Passwort aus dem Link. Hier funktionieren nur öffentliche Links.',
  'cmsSheet.link.empty': 'Füge einen Link zu einer Google-Tabelle oder einer CSV-Datei ein.',
  'cmsSheet.link.lookalike': 'Diese Adresse sieht nur aus wie Google Sheets. Kopiere den Link über „Freigeben“ in Google Sheets.',
  'cmsSheet.link.notALink': 'Das ist keine vollständige Webadresse. Prüfe den Link und füge ihn erneut ein.',
  'cmsSheet.link.notASheet': 'Das ist ein Google-Link, aber nicht zu einer Tabelle. Öffne die Tabelle und kopiere ihren Link.',
  'cmsSheet.link.notHttps': 'Hier funktionieren nur Links mit https://.',
  'cmsSheet.link.privateAddress': 'Dieser Link zeigt auf diesen Computer oder ein privates Netzwerk. Hier funktionieren nur öffentliche Links.',
  'cmsSheet.link.tooLong': 'Dieser Link ist zu lang. Kopiere ihn erneut über „Freigeben“ in Google Sheets.',
  'cmsSheet.link.unknownSheetLink': 'Stacki erkennt diesen Google-Sheets-Link nicht. Kopiere ihn über „Freigeben“ in Google Sheets.',
  'cmsSheet.listing.notFetched': '{collection} wurde auf diesem Computer noch nicht abgerufen. Nutze „Aktualisieren“.',
  'cmsSheet.menu.label': 'Tabellenoptionen',
  'cmsSheet.menu.openGoogle': 'In Google Sheets öffnen',
  'cmsSheet.menu.openLink': 'Link öffnen',
  'cmsSheet.menu.replace': 'Link ersetzen…',
  'cmsSheet.notASheet': '{collection} ist keine Tabellenquelle, die Stacki hinzugefügt hat.',
  'cmsSheet.problem.movedAway': 'Dieser Link leitet Stacki auf eine andere Website weiter, der Stacki nicht folgt.',
  'cmsSheet.problem.notFound': 'Google Sheets findet diese Tabelle nicht. Prüfe den Link.',
  'cmsSheet.problem.notShared': 'Diese Tabelle ist nicht freigegeben. Stelle sie auf „Jeder, der den Link hat“ (Betrachter).',
  'cmsSheet.problem.webPage': 'Dieser Link öffnet eine Webseite, keine CSV-Datei.',
  'cmsSheet.refresh.desktopTip': 'Aktualisiere diese Tabelle in Stacki Desktop. Es wird die in deiner Website gespeicherte Kopie angezeigt.',
  'cmsSheet.refresh.staleTag': 'Nicht aktualisiert',
  'cmsSheet.refresh.wait': 'Gerade eben aktualisiert. Versuche es in {seconds} s noch einmal.',
  'cmsSheet.refusal.addresses':
    'Einige Zeilen dieser Tabelle haben keine Seitenadresse oder teilen sich eine. Korrigiere sie in der Tabelle und lade sie dann erneut.',
  'cmsSheet.refusal.columnsChanged': 'Die Spalten dieser Tabelle passen nicht. Lade sie erneut oder verwende eine Tabelle mit denselben Spalten.',
  'cmsSheet.refusal.unreadable': 'Diese Tabelle konnte nicht als Tabelle gelesen werden.',
  'cmsSheet.replace.confirm': 'Link ersetzen',
  'cmsSheet.replace.tip': 'Der neue Link braucht dieselben Spalten, damit deine Seiten weiterhin die richtigen Werte zeigen.',
  'cmsSheet.replace.title': 'Link für {collection} ersetzen',
  'cmsSheet.settings.columnsInSheet': 'Die Spalten dieser Sammlung kommen aus der Tabelle. Ändere sie dort und aktualisiere dann.',
  'cmsSheet.step.csvLink': 'CSV-Datei auf {host}',
  'cmsSheet.step.firstTab': 'Erstes Tabellenblatt',
  'cmsSheet.step.googleSheet': 'Google-Tabelle',
  'cmsSheet.step.link': 'Link', // same
  'cmsSheet.step.linkPlaceholder': 'Google-Sheets- oder CSV-Link einfügen',
  'cmsSheet.step.linkTip':
    'Gib die Tabelle für „Jeder, der den Link hat“ (Betrachter) frei oder veröffentliche sie im Web und füge dann ihren Link ein. Jeder öffentliche CSV-Link funktioniert ebenfalls. Nur öffentliche Daten: keine Anmeldung, keine Schlüssel.',
  'cmsSheet.step.load': 'Laden',
  'cmsSheet.step.loadAgain': 'Erneut laden',
  'cmsSheet.step.publishedSheet': 'Veröffentlichte Google-Tabelle',
  'cmsSheet.step.snapshot': 'Kopie im Projekt speichern',
  'cmsSheet.step.snapshotTip':
    'Behält die Zeilen in {file}, damit deine Website auch dann gebaut wird, wenn die Tabelle nicht erreichbar ist. Stacki aktualisiert die Kopie bei jeder Aktualisierung.',
  'cmsSheet.step.tab': 'Tabellenblatt {tab}',
  'cmsSheet.step.tabTip': 'Um ein anderes Tabellenblatt zu nutzen, öffne es in Google Sheets und kopiere den Link erneut.',
  'cmsSheet.undo.replace': 'Tabellenlink ersetzen',
} as const satisfies CatalogOf<MessageKey>;
