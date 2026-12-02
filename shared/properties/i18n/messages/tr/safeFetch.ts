// Turkish `safeFetch` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/safeFetch';

export const messages = {
  'safeFetch.badAddress': 'Bu, tam bir web adresi değil. Bağlantıyı kontrol edip yeniden yapıştırın.',
  'safeFetch.badContentType.other': 'Bu bağlantı, Stacki’nin beklediği türde veri döndürmedi.',
  'safeFetch.badContentType.webPage': 'Bu bağlantı bir veri dosyası değil, bir web sayfası açıyor.',
  'safeFetch.badHeader': 'Bu bağlantının anahtarında gönderilemeyen karakterler var. Değerini Ayarlar’dan kontrol edin.',
  'safeFetch.badRedirect': 'Bu bağlantı Stacki’yi izlemeyeceği bir yere yönlendiriyor. Bunun yerine son adresi kullanın.',
  'safeFetch.badResponse': 'Bu web sitesi, Stacki’nin okuyamadığı bir yanıt gönderdi.',
  'safeFetch.blockedAddress': 'Bu bağlantı bu bilgisayara veya özel bir ağa işaret ediyor, bu yüzden Stacki açmaz.',
  'safeFetch.blockedPort': 'Stacki yalnızca standart güvenli bağlantı noktasındaki veya 1023’ün üzerindeki bir bağlantı noktasındaki bağlantıları açar.',
  'safeFetch.blockedScheme': 'Stacki yalnızca https:// ile başlayan güvenli bağlantıları açar.',
  'safeFetch.busy': 'Stacki şu anda aynı anda çok fazla şey getiriyor. Biraz sonra yeniden deneyin.',
  'safeFetch.connectFailure': 'Bu web sitesine ulaşılamadı. Bağlantıyı ve bilgisayarın çevrimiçi olup olmadığını kontrol edin.',
  'safeFetch.credentialsInAddress': 'Kullanıcı adını ve parolayı bağlantıdan kaldırın. Anahtarı bunun yerine üstbilgi olarak gönderin.',
  'safeFetch.dnsFailure': 'Stacki bu web sitesini bulamadı. Bağlantıda yazım hatası olup olmadığını kontrol edin.',
  'safeFetch.httpStatus': 'Bu web sitesi bir hatayla yanıt verdi ({status}).',
  'safeFetch.rateLimited': 'Stacki bu web sitesine çok sık istek gönderdi. Biraz sonra yeniden deneyin.',
  'safeFetch.timeout': 'Bu web sitesi {seconds} saniye içinde yanıt vermedi.',
  'safeFetch.tlsFailure': 'Bu web sitesinin güvenlik sertifikası doğrulanamadı, bu yüzden Stacki siteyi açmadı.',
  'safeFetch.tooLarge': 'Bu yanıt {size} boyutundan büyük, bu da Stacki’nin okuyabileceğinden fazla.',
  'safeFetch.tooManyRedirects': 'Bu bağlantı çok fazla kez yönlendiriyor.',
} as const satisfies CatalogOf<MessageKey>;
