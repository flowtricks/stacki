// Dutch `safeFetch` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/safeFetch';

export const messages = {
  'safeFetch.badAddress': 'Dat is geen volledig webadres. Controleer de link en plak hem opnieuw.',
  'safeFetch.badContentType.other': 'Die link gaf niet het soort gegevens terug dat Stacki verwachtte.',
  'safeFetch.badContentType.webPage': 'Die link opent een webpagina, geen gegevensbestand.',
  'safeFetch.badHeader': 'Een sleutel voor deze link bevat tekens die niet kunnen worden verstuurd. Controleer de waarde in Instellingen.',
  'safeFetch.badRedirect': 'Die link stuurt Stacki naar een plek die het niet volgt. Gebruik in plaats daarvan het uiteindelijke adres.',
  'safeFetch.badResponse': 'Die website stuurde een antwoord dat Stacki niet kon lezen.',
  'safeFetch.blockedAddress': 'Die link wijst naar deze computer of een privénetwerk, dus Stacki opent hem niet.',
  'safeFetch.blockedPort': 'Stacki opent alleen links op de standaard beveiligde poort of op een poort boven 1023.',
  'safeFetch.blockedScheme': 'Stacki opent alleen beveiligde links die beginnen met https://.',
  'safeFetch.busy': 'Stacki haalt veel tegelijk op. Probeer het zo meteen opnieuw.',
  'safeFetch.connectFailure': 'Die website was niet bereikbaar. Controleer de link en of deze computer online is.',
  'safeFetch.credentialsInAddress': 'Haal de gebruikersnaam en het wachtwoord uit de link. Stuur een sleutel in plaats daarvan als header mee.',
  'safeFetch.dnsFailure': 'Stacki kon die website niet vinden. Controleer de link op typfouten.',
  'safeFetch.httpStatus': 'Die website antwoordde met een fout ({status}).',
  'safeFetch.rateLimited': 'Stacki heeft die website te vaak gevraagd. Probeer het zo meteen opnieuw.',
  'safeFetch.timeout': 'Die website antwoordde niet binnen {seconds} seconden.',
  'safeFetch.tlsFailure': 'Het beveiligingscertificaat van die website kon niet worden gecontroleerd, dus Stacki heeft hem niet geopend.',
  'safeFetch.tooLarge': 'Dat antwoord is groter dan {size}, en dat is meer dan Stacki leest.',
  'safeFetch.tooManyRedirects': 'Die link verwijst te vaak door.',
} as const satisfies CatalogOf<MessageKey>;
