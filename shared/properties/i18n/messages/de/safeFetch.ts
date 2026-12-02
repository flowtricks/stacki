// German `safeFetch` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/safeFetch';

export const messages = {
  'safeFetch.badAddress': 'Das ist keine vollständige Webadresse. Prüfe den Link und füge ihn erneut ein.',
  'safeFetch.badContentType.other': 'Dieser Link hat nicht die Art von Daten geliefert, die Stacki erwartet hat.',
  'safeFetch.badContentType.webPage': 'Dieser Link öffnet eine Webseite, keine Datendatei.',
  'safeFetch.badHeader': 'Ein Schlüssel für diesen Link enthält Zeichen, die nicht gesendet werden können. Prüfe seinen Wert in den Einstellungen.',
  'safeFetch.badRedirect': 'Dieser Link leitet Stacki an eine Stelle weiter, der Stacki nicht folgt. Verwende stattdessen die endgültige Adresse.',
  'safeFetch.badResponse': 'Diese Website hat eine Antwort gesendet, die Stacki nicht lesen konnte.',
  'safeFetch.blockedAddress': 'Dieser Link zeigt auf diesen Computer oder ein privates Netzwerk, daher öffnet Stacki ihn nicht.',
  'safeFetch.blockedPort': 'Stacki öffnet nur Links am üblichen sicheren Port oder an einem Port über 1023.',
  'safeFetch.blockedScheme': 'Stacki öffnet nur sichere Links, die mit https:// beginnen.',
  'safeFetch.busy': 'Stacki ruft gerade viel gleichzeitig ab. Versuche es gleich noch einmal.',
  'safeFetch.connectFailure': 'Diese Website war nicht erreichbar. Prüfe den Link und ob dieser Computer online ist.',
  'safeFetch.credentialsInAddress': 'Entferne Benutzername und Passwort aus dem Link. Sende einen Schlüssel stattdessen als Header.',
  'safeFetch.dnsFailure': 'Stacki konnte diese Website nicht finden. Prüfe den Link auf Tippfehler.',
  'safeFetch.httpStatus': 'Diese Website hat mit einem Fehler geantwortet ({status}).',
  'safeFetch.rateLimited': 'Stacki hat diese Website zu oft angefragt. Versuche es gleich noch einmal.',
  'safeFetch.timeout': 'Diese Website hat nicht innerhalb von {seconds} Sekunden geantwortet.',
  'safeFetch.tlsFailure': 'Das Sicherheitszertifikat dieser Website konnte nicht geprüft werden, daher hat Stacki sie nicht geöffnet.',
  'safeFetch.tooLarge': 'Diese Antwort ist größer als {size} und damit größer, als Stacki lesen kann.',
  'safeFetch.tooManyRedirects': 'Dieser Link leitet zu oft weiter.',
} as const satisfies CatalogOf<MessageKey>;
