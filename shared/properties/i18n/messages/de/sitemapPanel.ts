// German `sitemapPanel` strings (the Sitemap panel). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/sitemapPanel';

export const messages = {
  'sitemapPanel.build.again': 'Erneut versuchen',
  'sitemapPanel.build.failed': 'Der letzte Build ist fehlgeschlagen',
  'sitemapPanel.build.first': 'Sitemap bauen',
  'sitemapPanel.build.help':
    'Baut deine Website im Hintergrund, um die genaue Sitemap zu zeigen, die sie veröffentlicht. Deine Projektdateien werden nicht geändert.',
  'sitemapPanel.code.show': 'Einrichtung als Code anzeigen',
  'sitemapPanel.dialog.done': 'Fertig',
  'sitemapPanel.empty.build': 'Baue deine Website einmal, um genau zu sehen, welche Seiten deine Sitemap auflistet.',
  'sitemapPanel.empty.building': 'Deine Seiten erscheinen hier, sobald der Build fertig ist.',
  'sitemapPanel.empty.buildingTitle': 'Deine Sitemap wird gebaut',
  'sitemapPanel.empty.desktop': 'Deine Sitemap entsteht, wenn deine Website gebaut wird.',
  'sitemapPanel.empty.desktopNote': 'In Stacki Desktop bauen',
  'sitemapPanel.empty.nothing': 'Deine Sitemap erscheint, sobald deine Website gebaut wurde oder ihre Vorschau läuft.',
  'sitemapPanel.empty.preview': 'Dein eigener Code erzeugt diese Sitemap. Starte die Vorschau, um sie zu sehen.',
  'sitemapPanel.empty.title': 'Noch keine Sitemap',
  'sitemapPanel.facts.justNow': 'gerade eben',
  'sitemapPanel.file.title': '{name} ansehen',
  'sitemapPanel.help.current': 'Aktuell: Dieser Build entspricht deinen Seiten und Einstellungen von jetzt.',
  'sitemapPanel.help.desktop':
    'Das Bauen läuft auf deinem Computer und ist daher in Stacki Desktop verfügbar. Öffne dieses Projekt dort, um es zu bauen und seine Sitemap zu sehen.',
  'sitemapPanel.help.earlier':
    'Früherer Build: die Sitemap, die dein letzter Build hinterlassen hat. Sie passt vielleicht nicht mehr zu deinen Seiten; baue erneut, um sicherzugehen.',
  'sitemapPanel.help.extra': 'Von Hand hinzugefügte Adressen: in deiner Sitemap aufgelistet, obwohl keine Seite dieses Projekts sie erzeugt.',
  'sitemapPanel.help.listed': 'Jede Seite, die deine Sitemap auflistet, damit Suchmaschinen sie finden können.',
  'sitemapPanel.help.live': 'Live: Deine laufende Vorschau hat diese Sitemap gerade erzeugt.',
  'sitemapPanel.help.missing':
    'Seiten deiner Website, die diese Sitemap nicht auflistet. Jede nennt den Grund in ihrem Tipp; Suchmaschinen können sie trotzdem über Links finden.',
  'sitemapPanel.help.paths': 'Seiten werden mit ihren Namen gezeigt, daneben ihre Adressen. Schalte das ein, um nur die Adressen zu zeigen.',
  'sitemapPanel.help.robots': 'robots.txt sagt Suchmaschinen, wo deine Sitemap liegt. Prüfe, ob sie hierher zeigt.',
  'sitemapPanel.help.rules': 'Seiten und Ordner, die deine Sitemap auslässt. Entferne einen Eintrag, um ihn beim nächsten Build wieder aufzulisten.',
  'sitemapPanel.help.server': 'Bei jedem Besuch gebaut: Ein Server erzeugt diese Seite, wenn jemand sie öffnet, statt einmal beim Bauen deiner Website.',
  'sitemapPanel.help.settings':
    'Wähle, welche Seiten deine Sitemap auflistet, füge andere Adressen hinzu und lege fest, wie oft sich Seiten ändern und wie wichtig sie sind.',
  'sitemapPanel.help.sitemap':
    'Eine Sitemap listet die Seiten deiner Website auf, damit Suchmaschinen sie alle finden. Sie entsteht, wenn deine Website gebaut wird.',
  'sitemapPanel.help.stale':
    'Veraltet: Du hast Seiten oder Einstellungen nach diesem Build geändert. Baue erneut, um die Sitemap zu sehen, die deine Website jetzt veröffentlichen würde.',
  'sitemapPanel.menu.copy': 'Sitemap-Adresse kopieren',
  'sitemapPanel.menu.file': 'sitemap.xml ansehen',
  'sitemapPanel.menu.fileHelp': 'Die Datei genau so, wie sie gebaut wurde, nur lesbar.',
  'sitemapPanel.menu.paths': 'Nur Adressen zeigen',
  'sitemapPanel.menu.robots': 'robots.txt prüfen',
  'sitemapPanel.menu.settings': 'Sitemap-Einstellungen…',
  'sitemapPanel.options.title': 'Optionen für {name}',
  'sitemapPanel.row.actions': 'Aktionen für {name}',
  'sitemapPanel.row.edit': 'Adresse bearbeiten',
  'sitemapPanel.row.open': 'In Seiten zeigen',
  'sitemapPanel.row.openHelp': 'Öffnet {name} im Seitenbereich und auf der Canvas.',
  'sitemapPanel.row.options': 'Seitenoptionen…',
  'sitemapPanel.row.optionsHelp': 'Wann sie sich zuletzt geändert hat, wie oft sie sich ändert und wie wichtig sie ist.',
  'sitemapPanel.row.remove': 'Adresse entfernen',
  'sitemapPanel.search.clear': 'Suche löschen',
  'sitemapPanel.search.none': 'Keine Seite passt zu „{query}“.',
  'sitemapPanel.settings.pages': 'Ausgelassene Seiten',
  'sitemapPanel.settings.title': 'Sitemap-Einstellungen',
  'sitemapPanel.source.code': 'Dein Code',
  'sitemapPanel.source.emdash': 'EmDash', // same
  'sitemapPanel.source.file': 'Eine Datei',
  'sitemapPanel.state.current': 'Aktuell',
  'sitemapPanel.state.earlier': 'Früherer Build',
  'sitemapPanel.state.live': 'Live', // same
  'sitemapPanel.state.stale': 'Veraltet',
  'sitemapPanel.tab.empty': 'Hier ist nichts.',
  'sitemapPanel.tab.extra': 'Hinzugefügt',
  'sitemapPanel.tab.listed': 'Aufgelistet',
  'sitemapPanel.tab.missing': 'Fehlend',
  'sitemapPanel.version.result': 'Neueste',
} as const satisfies CatalogOf<MessageKey>;
