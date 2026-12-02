// French `siteIntegrations` strings (Settings > Site, the Add-ons rows). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/siteIntegrations';

export const messages = {
  'siteIntegrations.addItem': 'Ajouter à {option}',
  'siteIntegrations.addItemPlaceholder': 'Ajouter…',
  'siteIntegrations.codeHelp': 'Calculé par du code, donc Stacki l’affiche sans le modifier. Ouvrez-le en code pour le changer.',
  'siteIntegrations.done.option': 'Option de l’extension enregistrée.',
  'siteIntegrations.done.remove': 'Extension retirée de astro.config.',
  'siteIntegrations.error.code': 'Cette extension est écrite d’une façon que Stacki ne peut pas modifier sans risque. Modifiez-la en code.',
  'siteIntegrations.error.undo': 'Cette modification de l’extension n’a pas pu être annulée. astro.config a peut-être changé depuis.',
  'siteIntegrations.invalidNumber': '{option} attend un nombre.',
  'siteIntegrations.notDirect':
    'Cette extension est ajoutée par du code (derrière une condition, ou dans une liste construite par du code), donc elle est affichée ici, pas modifiée.',
  'siteIntegrations.option.exclude': 'Fichiers à exclure',
  'siteIntegrations.option.include': 'Fichiers à inclure',
  'siteIntegrations.option.mdx.gfm': 'Markdown de style GitHub',
  'siteIntegrations.option.mdx.optimize': 'Optimiser la sortie',
  'siteIntegrations.option.mdx.syntaxHighlight': 'Coloration du code',
  'siteIntegrations.option.preact.compat': 'Compatibilité React',
  'siteIntegrations.option.sitemap.changefreq': 'Fréquence de changement',
  'siteIntegrations.option.sitemap.customPages': 'Pages supplémentaires',
  'siteIntegrations.option.sitemap.entryLimit': 'Pages par fichier sitemap',
  'siteIntegrations.option.sitemap.filter': 'Pages à exclure',
  'siteIntegrations.option.sitemap.i18n': 'Langues',
  'siteIntegrations.option.sitemap.lastmod': 'Dernière modification',
  'siteIntegrations.option.sitemap.priority': 'Priorité',
  'siteIntegrations.option.tailwind.applyBaseStyles': 'Styles de base',
  'siteIntegrations.options': 'Options', // same
  'siteIntegrations.remove': 'Retirer {name}',
  'siteIntegrations.removeItem': 'Retirer {item}',
  'siteIntegrations.resolvedHelp': 'La valeur que donne astro.config, lue dans le fichier sans l’exécuter.',
  'siteIntegrations.undo.option': 'Modifier l’option de l’extension',
  'siteIntegrations.undo.remove': 'Retirer l’extension',
} as const satisfies CatalogOf<MessageKey>;
