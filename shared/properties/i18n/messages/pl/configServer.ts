// Polish `configServer` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configServer';

export const messages = {
  'configServer.actionBodySize': 'Największe żądanie formularza lub akcji',
  'configServer.actionBodySizeHelp': 'Najwięcej danych, w bajtach, jakie formularz lub akcja może wysłać do strony tworzonej na żądanie. Domyślnie 1 MB.',
  'configServer.allowedDomains': 'Dozwolone hosty przekazywania',
  'configServer.allowedDomainsHelp': 'Hosty, które proxy przed Twoją witryną może podać, przekazując żądania. Zapisywane jako kod.',
  'configServer.allowedHosts': 'Dozwolone adresy podglądu',
  'configServer.allowedHostsHelp':
    'Inne nazwy, pod którymi można otworzyć podgląd, na przykład mysite.test. Potrzebne, gdy tunel lub proxy przekazuje do niego ruch.',
  'configServer.csp': 'Content Security Policy', // same
  'configServer.cspHelp': 'Dodaje politykę, która mówi przeglądarkom, jakie skrypty i style mogą działać. Szczegółowe polityki zapisuje się jako kod.',
  'configServer.envSchemaHelp': 'Zmienne środowiskowe, których oczekuje Twoja witryna, według nazw. Ich typy i wartości zostają w kodzie i plikach .env.',
  'configServer.headers': 'Nagłówki podglądu',
  'configServer.headersHelp': 'Dodatkowe nagłówki HTTP, które podgląd wysyła z każdą stroną. Zapisywane jako kod.',
  'configServer.islandBodySize': 'Największe żądanie server island',
  'configServer.islandBodySizeHelp': 'Najwięcej danych, w bajtach, jakie server island może odesłać. Domyślnie 1 MB.',
  'configServer.open': 'Otwórz kartę przeglądarki',
  'configServer.openHelp': 'Otwiera przeglądarkę, gdy startuje własny serwer Astro. Podgląd Stacki tego nie potrzebuje.',
  'configServer.toolbarPlacement': 'Położenie paska narzędzi',
  'configServer.toolbarPlacement.center': 'Na dole pośrodku',
  'configServer.toolbarPlacement.left': 'Na dole po lewej',
  'configServer.toolbarPlacement.right': 'Na dole po prawej',
  'configServer.toolbarPlacementHelp': 'Gdzie w podglądzie znajduje się pasek narzędzi Astro.',
  'configServer.validateSecrets': 'Sprawdź sekrety przy starcie',
  'configServer.validateSecretsHelp': 'Sprawdza, czy zmienne tajne są dostępne przy starcie witryny, a nie dopiero gdy używa ich strona.',
} as const satisfies CatalogOf<MessageKey>;
