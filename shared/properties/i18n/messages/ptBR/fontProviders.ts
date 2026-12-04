// Brazilian Portuguese `fontProviders` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontProviders';

export const messages = {
  'fontProviders.adobe.load': 'Mostrar as fontes',
  'fontProviders.adobe.notFound': 'O Adobe Fonts não tem nenhum projeto web publicado com este ID. Confira o ID e publique o projeto em fonts.adobe.com.',
  'fontProviders.adobe.project': 'ID do projeto web',
  'fontProviders.adobe.projectHelp':
    'Em fonts.adobe.com, abra Minhas Adobe Fonts e depois Projetos web. O ID é o código curto mostrado com o seu projeto. Ele não é uma senha: toda página que usa o projeto o mostra. O Stacki nunca pede sua senha da Adobe.',
  'fontProviders.adobe.projectPlaceholder': 'abc1234', // same
  'fontProviders.custom': 'O Stacki não consegue ler este provedor, então o deixa como está. Altere no código.',
  'fontProviders.draft.package': 'Escolha o pacote de onde vem a fonte.',
  'fontProviders.draft.project': 'Digite o ID do seu projeto web do Adobe Fonts.',
  'fontProviders.freeCommercial': 'Grátis para uso comercial',
  'fontProviders.fromProvider': 'Do {provider}',
  'fontProviders.package.add': 'Adicionar um pacote…',
  'fontProviders.package.choose': 'Escolha um pacote',
  'fontProviders.package.chooseFamily': 'Escolha uma fonte',
  'fontProviders.package.family': 'Fonte',
  'fontProviders.package.familyHelp': 'As fontes que a folha de estilo do pacote declara.',
  'fontProviders.package.none': 'Ainda não há pacotes de fontes neste projeto.',
  'fontProviders.package.notInstalled': 'No package.json, ainda não instalado',
  'fontProviders.package.package': 'Pacote',
  'fontProviders.package.packageHelp':
    'Pacotes de fontes que seu projeto lista no package.json. Quando o site é compilado, o Astro lê os arquivos da fonte no pacote.',
  'fontProviders.provider.googleicons': 'Google Icons', // same
  'fontProviders.support.mayNot': 'Pode não ser compatível',
  'fontProviders.support.missing': '{name} não está nesta fonte, então não tem efeito.',
  'fontProviders.support.remove': 'Remover {name}',
  'fontProviders.support.unknown': 'Não foi possível verificar o que esta fonte suporta.',
} as const satisfies CatalogOf<MessageKey>;
