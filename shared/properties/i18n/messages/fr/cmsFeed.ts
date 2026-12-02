// French `cmsFeed` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsFeed';

export const messages = {
  'cmsFeed.format.atom': 'Atom', // same
  'cmsFeed.format.rdf': 'RSS 1.0', // same
  'cmsFeed.format.rss': 'RSS', // same
  'cmsFeed.idFrom.guid': 'ID de l’article',
  'cmsFeed.idFrom.link': 'Lien de l’article',
  'cmsFeed.idFrom.title': 'Titre de l’article',
  'cmsFeed.menu.open': 'Ouvrir le flux dans le navigateur',
  'cmsFeed.menu.replace': 'Remplacer le lien…',
  'cmsFeed.notFeedSource': '{collection} n’est pas une source de flux.',
  'cmsFeed.pageWithoutFeed': 'Cette page n’indique aucun flux. Collez plutôt l’adresse du flux lui-même.',
  'cmsFeed.problem.badCharacter': 'Ce flux contient un caractère non autorisé dans un flux (ligne {line}, colonne {column}).',
  'cmsFeed.problem.declarations': 'Ce flux déclare ses propres entités, que Stacki ne lit pas par sécurité.',
  'cmsFeed.problem.malformed': 'Ce flux contient une erreur dans son balisage (ligne {line}, colonne {column}).',
  'cmsFeed.problem.notFeed': 'Ce lien ouvre un fichier, mais pas un flux RSS ou Atom.',
  'cmsFeed.problem.notUtf8': 'Ce flux n’est pas un texte UTF-8 valide.',
  'cmsFeed.problem.otherEncoding': 'Ce flux n’est pas enregistré en texte UTF-8. Demandez à son responsable de le publier en UTF-8.',
  'cmsFeed.problem.tooBig': 'Ce flux est construit d’une façon trop volumineuse pour être lu en toute sécurité (ligne {line}, colonne {column}).',
  'cmsFeed.problem.tooLarge': 'Ce flux dépasse 5 MB.',
  'cmsFeed.problem.tooManyItems': 'Ce flux contient plus de 1 000 articles.',
  'cmsFeed.refresh.done': {
    one: 'Flux actualisé : {count} article.',
    other: 'Flux actualisé : {count} articles.',
  },
  'cmsFeed.remove.tip': 'La copie enregistrée des articles est supprimée aussi. Annuler ramène tout.',
  'cmsFeed.replace.action': 'Remplacer',
  'cmsFeed.replace.title': 'Remplacer le lien du flux',
  'cmsFeed.step.address': 'Adresse du flux ou du site web',
  'cmsFeed.step.addressPlaceholder': 'https://example.com/feed.xml', // same
  'cmsFeed.step.chooseFeed': 'Flux',
  'cmsFeed.step.chooseTip': 'Ce site web propose {count} flux. Choisissez-en un.',
  'cmsFeed.step.find': 'Trouver le flux',
  'cmsFeed.step.idFrom': 'Adresses de page issues de',
  'cmsFeed.step.itemsMax': 'Articles à conserver',
  'cmsFeed.step.itemsMaxTip': 'Les articles les plus récents, jusqu’à 200.',
  'cmsFeed.step.plainTextTip': 'Les articles sont conservés en texte brut : leur mise en forme est omise.',
  'cmsFeed.step.postCount': {
    one: '{count} article',
    other: '{count} articles',
  },
  'cmsFeed.step.preview': 'Premiers articles de {title}',
  'cmsFeed.step.snapshot': 'Enregistrer une copie dans le site',
  'cmsFeed.step.snapshotTip': 'Si le flux est inaccessible lors de la génération du site, cette copie enregistrée est utilisée.',
  'cmsFeed.step.suggested': 'Suggéré',
  'cmsFeed.undo.replace': 'Remplacer le lien du flux',
} as const satisfies CatalogOf<MessageKey>;
