// German `deepLink` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/deepLink';

export const messages = {
  'deepLink.copy.done': 'Öffnen-Link kopiert',
  'deepLink.copy.failed': 'Stacki konnte den Öffnen-Link nicht kopieren.',
  'deepLink.copy.menu': 'Öffnen-Link kopieren',
  'deepLink.copy.none': 'Dieses Projekt ist nicht mit GitHub oder einem anderen Host verbunden, deshalb hat es noch keinen Öffnen-Link.',
  'deepLink.dialog.branch': 'Branch', // same
  'deepLink.dialog.destination': 'Gespeichert unter',
  'deepLink.dialog.download.body': 'Stacki lädt dieses Projekt nach {destination} herunter und öffnet es.',
  'deepLink.dialog.download.title': '{project} von {source} öffnen?',
  'deepLink.dialog.downloading': 'Wird heruntergeladen …',
  'deepLink.dialog.existing.body': 'Du hast dieses Projekt bereits in {path}. Es wird nichts heruntergeladen.',
  'deepLink.dialog.existing.confirm': 'Vorhandenes Projekt öffnen',
  'deepLink.dialog.existing.title': '{project} von {source} öffnen?',
  'deepLink.dialog.folder.body': 'Stacki öffnet das Projekt in {path}.',
  'deepLink.dialog.folder.title': '{project} öffnen?',
  'deepLink.dialog.open': 'Öffnen',
  'deepLink.dialog.subfolder': 'Website-Ordner',
  'deepLink.dialog.trust':
    'Ein Link hat Stacki gebeten, dieses Projekt zu öffnen. Beim Öffnen startet die Website des Projekts auf diesem Computer und führt dabei den eigenen Code des Projekts aus. Öffne daher nur Projekte, denen du vertraust.',
  'deepLink.failure.accessDenied': 'Stacki konnte dieses Projekt nicht herunterladen. Prüfe, ob du Zugriff darauf hast, und öffne den Link dann erneut.',
  'deepLink.failure.branchMissing': 'Dieses Projekt hat keinen Branch mit dem Namen aus dem Link.',
  'deepLink.failure.destinationTaken': 'Ein Ordner mit dem Namen dieses Projekts ist aufgetaucht, während Stacki sich vorbereitet hat. Öffne den Link erneut.',
  'deepLink.failure.downloadFailed': 'Stacki konnte dieses Projekt nicht herunterladen.',
  'deepLink.failure.gitMissing': 'Stacki braucht Git, um Projekte herunterzuladen. Installiere Git und öffne den Link dann erneut.',
  'deepLink.failure.notProject': 'Der Ordner in diesem Link ist kein Projekt, das Stacki öffnen kann.',
  'deepLink.failure.offline': 'Stacki konnte den Speicherort dieses Projekts nicht erreichen. Prüfe deine Verbindung und öffne den Link dann erneut.',
  'deepLink.failure.signIn': 'Bei GitHub anmelden',
  'deepLink.failure.signInNeeded':
    'Stacki konnte dieses Projekt nicht herunterladen. Falls es privat ist, melde dich bei GitHub an und öffne den Link dann erneut.',
  'deepLink.failure.signedIn': 'Bei GitHub angemeldet. Öffne den Link erneut, um das Projekt herunterzuladen.',
  'deepLink.failure.subfolderMissing': 'Das Projekt wurde heruntergeladen, aber der Ordner aus dem Link ist nicht darin.',
  'deepLink.failure.timedOut': 'Der Download hat zu lange gedauert und wurde gestoppt. Öffne den Link erneut, um es noch einmal zu versuchen.',
  'deepLink.menu.title': 'Projektoptionen',
  'deepLink.notice.cooldown': 'Du hast diesen Link gerade abgebrochen. Versuche es gleich noch einmal.',
  'deepLink.notice.credentials': 'Dieser Link enthält ein Passwort oder einen Token, deshalb verwendet Stacki ihn nicht.',
  'deepLink.notice.invalid': 'Stacki kann diesen Link nicht öffnen. Er ist kein Öffnen-Link von Stacki.',
  'deepLink.notice.newerVersion': 'Dieser Link wurde für eine neuere Version von Stacki erstellt. Aktualisiere Stacki und öffne ihn dann erneut.',
  'deepLink.notice.noRoom': 'Stacki hat keinen freien Ordnernamen gefunden, um dieses Projekt herunterzuladen.',
  'deepLink.notice.notProject': 'Am Ordner aus diesem Link gibt es kein Astro-Projekt.',
  'deepLink.notice.queued': 'Ein weiterer Link wartet. Stacki fragt als Nächstes danach.',
  'deepLink.notice.remote': 'Stacki kann nicht von der Adresse in diesem Link herunterladen. Links dürfen nur https- oder ssh-Adressen verwenden.',
  'deepLink.notice.replaced': 'Ein neuerer Link hat den wartenden ersetzt.',
  'deepLink.notice.tooLong': 'Dieser Link ist zu lang, als dass Stacki ihn öffnen könnte.',
  'deepLink.notice.unknownHost':
    'Stacki öffnet keine Projekte von {host}. Links können Projekte von GitHub, GitLab, Bitbucket und Orten öffnen, von denen deine Projekte bereits stammen.',
  'deepLink.notice.unknownPart': 'Dieser Link fordert etwas an, das diese Version von Stacki nicht kennt, deshalb wurde er nicht geöffnet.',
  'deepLink.page.missing': 'Die Seite aus dem Link gibt es in diesem Projekt nicht, deshalb hat Stacki die Startseite geöffnet.',
} as const satisfies CatalogOf<MessageKey>;
