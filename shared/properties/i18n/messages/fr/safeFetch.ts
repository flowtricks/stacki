// French `safeFetch` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/safeFetch';

export const messages = {
  'safeFetch.badAddress': 'Ce n’est pas une adresse web complète. Vérifiez le lien et collez-le à nouveau.',
  'safeFetch.badContentType.other': 'Ce lien n’a pas renvoyé le type de données attendu par Stacki.',
  'safeFetch.badContentType.webPage': 'Ce lien ouvre une page web, pas un fichier de données.',
  'safeFetch.badHeader': 'Une clé de ce lien contient des caractères qui ne peuvent pas être envoyés. Vérifiez sa valeur dans les Réglages.',
  'safeFetch.badRedirect': 'Ce lien envoie Stacki vers une destination qu’il ne suivra pas. Utilisez plutôt l’adresse finale.',
  'safeFetch.badResponse': 'Ce site web a envoyé une réponse que Stacki n’a pas pu lire.',
  'safeFetch.blockedAddress': 'Ce lien pointe vers cet ordinateur ou un réseau privé, donc Stacki ne l’ouvrira pas.',
  'safeFetch.blockedPort': 'Stacki n’ouvre que les liens sur le port sécurisé standard, ou sur un port supérieur à 1023.',
  'safeFetch.blockedScheme': 'Stacki n’ouvre que les liens sécurisés qui commencent par https://.',
  'safeFetch.busy': 'Stacki récupère beaucoup de choses à la fois. Réessayez dans un instant.',
  'safeFetch.connectFailure': 'Impossible d’atteindre ce site web. Vérifiez le lien et que cet ordinateur est en ligne.',
  'safeFetch.credentialsInAddress': 'Retirez le nom d’utilisateur et le mot de passe du lien. Envoyez plutôt une clé dans un en-tête.',
  'safeFetch.dnsFailure': 'Stacki n’a pas trouvé ce site web. Vérifiez qu’il n’y a pas de faute de frappe dans le lien.',
  'safeFetch.httpStatus': 'Ce site web a répondu par une erreur ({status}).',
  'safeFetch.rateLimited': 'Stacki a trop sollicité ce site web. Réessayez dans un instant.',
  'safeFetch.timeout': 'Ce site web n’a pas répondu en {seconds} secondes.',
  'safeFetch.tlsFailure': 'Le certificat de sécurité de ce site web n’a pas pu être vérifié, donc Stacki ne l’a pas ouvert.',
  'safeFetch.tooLarge': 'Cette réponse dépasse {size}, ce qui est plus que ce que Stacki lit.',
  'safeFetch.tooManyRedirects': 'Ce lien redirige trop de fois.',
} as const satisfies CatalogOf<MessageKey>;
