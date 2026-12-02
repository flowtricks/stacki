// Brazilian Portuguese `cmsFeed` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsFeed';

export const messages = {
  'cmsFeed.format.atom': 'Atom', // same
  'cmsFeed.format.rdf': 'RSS 1.0', // same
  'cmsFeed.format.rss': 'RSS', // same
  'cmsFeed.idFrom.guid': 'ID da publicação',
  'cmsFeed.idFrom.link': 'Link da publicação',
  'cmsFeed.idFrom.title': 'Título da publicação',
  'cmsFeed.menu.open': 'Abrir feed no navegador',
  'cmsFeed.menu.replace': 'Substituir link…',
  'cmsFeed.notFeedSource': '{collection} não é uma fonte de feed.',
  'cmsFeed.pageWithoutFeed': 'Essa página não indica um feed. Cole o endereço do próprio feed.',
  'cmsFeed.problem.badCharacter': 'Este feed tem um caractere que não é permitido em um feed (linha {line}, coluna {column}).',
  'cmsFeed.problem.declarations': 'Este feed declara entidades próprias, que o Stacki não lê por segurança.',
  'cmsFeed.problem.malformed': 'Este feed tem um erro na marcação (linha {line}, coluna {column}).',
  'cmsFeed.problem.notFeed': 'Esse link abre um arquivo, mas não um feed RSS ou Atom.',
  'cmsFeed.problem.notUtf8': 'Este feed não é um texto UTF-8 válido.',
  'cmsFeed.problem.otherEncoding': 'Este feed não está salvo como texto UTF-8. Peça ao responsável que o publique em UTF-8.',
  'cmsFeed.problem.tooBig': 'Este feed é construído de um jeito grande demais para ser lido com segurança (linha {line}, coluna {column}).',
  'cmsFeed.problem.tooLarge': 'Este feed tem mais de 5 MB.',
  'cmsFeed.problem.tooManyItems': 'Este feed tem mais de 1.000 publicações.',
  'cmsFeed.refresh.done': {
    one: 'Feed atualizado: {count} publicação.',
    other: 'Feed atualizado: {count} publicações.',
  },
  'cmsFeed.remove.tip': 'A cópia salva das publicações também some. Desfazer traz tudo de volta.',
  'cmsFeed.replace.action': 'Substituir',
  'cmsFeed.replace.title': 'Substituir link do feed',
  'cmsFeed.step.address': 'Endereço do feed ou do site',
  'cmsFeed.step.addressPlaceholder': 'https://example.com/feed.xml', // same
  'cmsFeed.step.chooseFeed': 'Feed', // same
  'cmsFeed.step.chooseTip': 'Este site oferece {count} feeds. Escolha um.',
  'cmsFeed.step.find': 'Encontrar feed',
  'cmsFeed.step.idFrom': 'Endereços das páginas a partir de',
  'cmsFeed.step.itemsMax': 'Publicações a manter',
  'cmsFeed.step.itemsMaxTip': 'As mais recentes, até 200.',
  'cmsFeed.step.plainTextTip': 'As publicações são mantidas como texto simples: a formatação fica de fora.',
  'cmsFeed.step.postCount': {
    one: '{count} publicação',
    other: '{count} publicações',
  },
  'cmsFeed.step.preview': 'Primeiras publicações de {title}',
  'cmsFeed.step.snapshot': 'Salvar uma cópia no site',
  'cmsFeed.step.snapshotTip': 'Se o feed não puder ser acessado quando o site for gerado, esta cópia salva será usada.',
  'cmsFeed.step.suggested': 'Sugerido',
  'cmsFeed.undo.replace': 'Substituir link do feed',
} as const satisfies CatalogOf<MessageKey>;
