// Brazilian Portuguese `fontOrigins` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontOrigins';

export const messages = {
  'fontOrigins.adobe.load': 'Mostrar as fontes',
  'fontOrigins.adobe.notFound': 'O Adobe Fonts não tem nenhum projeto web publicado com este ID. Confira o ID e publique o projeto em fonts.adobe.com.',
  'fontOrigins.adobe.project': 'ID do projeto web',
  'fontOrigins.adobe.projectHelp':
    'Em fonts.adobe.com, abra Minhas Adobe Fonts e depois Projetos web. O ID é o código curto mostrado com o seu projeto. Ele não é uma senha: toda página que usa o projeto o mostra. O Stacki nunca pede sua senha da Adobe.',
  'fontOrigins.adobe.projectPlaceholder': 'abc1234', // same
  'fontOrigins.custom': 'O Stacki não consegue ler este provedor, então o deixa como está. Altere no código.',
  'fontOrigins.draft.package': 'Escolha o pacote de onde vem a fonte.',
  'fontOrigins.draft.project': 'Digite o ID do seu projeto web do Adobe Fonts.',
  'fontOrigins.freeCommercial': 'Grátis para uso comercial',
  'fontOrigins.fromProvider': 'Do {provider}',
  'fontOrigins.package.add': 'Adicionar um pacote…',
  'fontOrigins.package.choose': 'Escolha um pacote',
  'fontOrigins.package.chooseFamily': 'Escolha uma fonte',
  'fontOrigins.package.family': 'Fonte',
  'fontOrigins.package.familyHelp': 'As fontes que a folha de estilo do pacote declara.',
  'fontOrigins.package.none': 'Ainda não há pacotes de fontes neste projeto.',
  'fontOrigins.package.notInstalled': 'No package.json, ainda não instalado',
  'fontOrigins.package.package': 'Pacote',
  'fontOrigins.package.packageHelp':
    'Pacotes de fontes que seu projeto lista no package.json. Quando o site é compilado, o Astro lê os arquivos da fonte no pacote.',
  'fontOrigins.provider.googleicons': 'Google Icons', // same
  'fontOrigins.support.mayNot': 'Pode não ser compatível',
  'fontOrigins.support.missing': '{name} não está nesta fonte, então não tem efeito.',
  'fontOrigins.support.remove': 'Remover {name}',
  'fontOrigins.support.unknown': 'Não foi possível verificar o que esta fonte suporta.',
} as const satisfies CatalogOf<MessageKey>;
