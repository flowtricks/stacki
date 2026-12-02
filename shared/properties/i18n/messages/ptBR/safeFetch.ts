// Brazilian Portuguese `safeFetch` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/safeFetch';

export const messages = {
  'safeFetch.badAddress': 'Esse não é um endereço web completo. Confira o link e cole de novo.',
  'safeFetch.badContentType.other': 'Esse link não retornou o tipo de dados que o Stacki esperava.',
  'safeFetch.badContentType.webPage': 'Esse link abre uma página web, não um arquivo de dados.',
  'safeFetch.badHeader': 'Uma chave deste link tem caracteres que não podem ser enviados. Confira o valor dela em Configurações.',
  'safeFetch.badRedirect': 'Esse link leva o Stacki a um lugar que ele não vai seguir. Use o endereço final.',
  'safeFetch.badResponse': 'Esse site enviou uma resposta que o Stacki não conseguiu ler.',
  'safeFetch.blockedAddress': 'Esse link aponta para este computador ou para uma rede privada, então o Stacki não vai abri-lo.',
  'safeFetch.blockedPort': 'O Stacki só abre links na porta segura padrão ou em uma porta acima de 1023.',
  'safeFetch.blockedScheme': 'O Stacki só abre links seguros que começam com https://.',
  'safeFetch.busy': 'O Stacki está buscando muita coisa ao mesmo tempo. Tente de novo em instantes.',
  'safeFetch.connectFailure': 'Não foi possível acessar esse site. Confira o link e se este computador está online.',
  'safeFetch.credentialsInAddress': 'Remova o nome de usuário e a senha do link. Envie uma chave como cabeçalho.',
  'safeFetch.dnsFailure': 'O Stacki não encontrou esse site. Confira se o link tem erros de digitação.',
  'safeFetch.httpStatus': 'Esse site respondeu com um erro ({status}).',
  'safeFetch.rateLimited': 'O Stacki consultou esse site vezes demais. Tente de novo em instantes.',
  'safeFetch.timeout': 'Esse site não respondeu em {seconds} segundos.',
  'safeFetch.tlsFailure': 'Não foi possível verificar o certificado de segurança desse site, então o Stacki não o abriu.',
  'safeFetch.tooLarge': 'Essa resposta é maior que {size}, mais do que o Stacki lê.',
  'safeFetch.tooManyRedirects': 'Esse link redireciona vezes demais.',
} as const satisfies CatalogOf<MessageKey>;
