// Brazilian Portuguese `cmsSheet` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSheet';

export const messages = {
  'cmsSheet.desktopOnly': 'As planilhas são buscadas no Stacki Desktop. Abra este site lá para adicionar ou atualizar uma.',
  'cmsSheet.link.credentials': 'Remova o nome de usuário e a senha do link. Aqui só funcionam links públicos.',
  'cmsSheet.link.empty': 'Cole um link de uma Google Sheet ou de um arquivo CSV.',
  'cmsSheet.link.lookalike': 'Esse endereço só parece ser do Google Sheets. Copie o link em Compartilhar no Google Sheets.',
  'cmsSheet.link.notALink': 'Esse não é um endereço web completo. Confira o link e cole de novo.',
  'cmsSheet.link.notASheet': 'Esse é um link do Google, mas não de uma planilha. Abra a planilha e copie o link dela.',
  'cmsSheet.link.notHttps': 'Aqui só funcionam links com https://.',
  'cmsSheet.link.privateAddress': 'Esse link aponta para este computador ou para uma rede privada. Aqui só funcionam links públicos.',
  'cmsSheet.link.tooLong': 'Esse link é longo demais. Copie-o de novo em Compartilhar no Google Sheets.',
  'cmsSheet.link.unknownSheetLink': 'O Stacki não reconhece este link do Google Sheets. Copie-o em Compartilhar no Google Sheets.',
  'cmsSheet.listing.notFetched': '{collection} ainda não foi buscada neste computador. Use Atualizar.',
  'cmsSheet.menu.label': 'Opções da planilha',
  'cmsSheet.menu.openGoogle': 'Abrir no Google Sheets',
  'cmsSheet.menu.openLink': 'Abrir link',
  'cmsSheet.menu.replace': 'Substituir link…',
  'cmsSheet.notASheet': '{collection} não é uma fonte de planilha adicionada pelo Stacki.',
  'cmsSheet.problem.movedAway': 'Esse link leva o Stacki a outro site, então o Stacki não o segue.',
  'cmsSheet.problem.notFound': 'O Google Sheets não encontra esta planilha. Confira o link.',
  'cmsSheet.problem.notShared': 'Esta planilha não está compartilhada. Defina como “Qualquer pessoa com o link”.',
  'cmsSheet.problem.webPage': 'Esse link abre uma página web, não um arquivo CSV.',
  'cmsSheet.refresh.desktopTip': 'Atualize esta planilha no Stacki Desktop. Mostrando a cópia salva no seu site.',
  'cmsSheet.refresh.staleTag': 'Não atualizada',
  'cmsSheet.refresh.wait': 'Atualizada agora há pouco. Tente de novo em {seconds} s.',
  'cmsSheet.refusal.addresses': 'Algumas linhas desta planilha não têm endereço de página ou compartilham um. Corrija-as na planilha e carregue de novo.',
  'cmsSheet.refusal.columnsChanged': 'As colunas desta planilha não coincidem. Carregue de novo ou use uma planilha com as mesmas colunas.',
  'cmsSheet.refusal.unreadable': 'Não foi possível ler esta planilha como tabela.',
  'cmsSheet.replace.confirm': 'Substituir link',
  'cmsSheet.replace.tip': 'O novo link precisa ter as mesmas colunas, para que suas páginas continuem mostrando os valores certos.',
  'cmsSheet.replace.title': 'Substituir o link de {collection}',
  'cmsSheet.settings.columnsInSheet': 'As colunas desta coleção vêm da planilha. Altere-as lá e depois atualize.',
  'cmsSheet.step.csvLink': 'Arquivo CSV em {host}',
  'cmsSheet.step.firstTab': 'Primeira aba',
  'cmsSheet.step.googleSheet': 'Google Sheet', // same
  'cmsSheet.step.link': 'Link', // same
  'cmsSheet.step.linkPlaceholder': 'Cole um link do Google Sheets ou de um CSV',
  'cmsSheet.step.linkTip':
    'Compartilhe a planilha como “Qualquer pessoa com o link” ou publique-a na web e cole o link dela. Qualquer link público de CSV também funciona. Só dados públicos: sem login, sem chaves.',
  'cmsSheet.step.load': 'Carregar',
  'cmsSheet.step.loadAgain': 'Carregar de novo',
  'cmsSheet.step.publishedSheet': 'Google Sheet publicada',
  'cmsSheet.step.snapshot': 'Salvar uma cópia no projeto',
  'cmsSheet.step.snapshotTip':
    'Mantém as linhas em {file}, para que seu site continue sendo gerado quando a planilha não puder ser acessada. O Stacki atualiza a cópia a cada atualização.',
  'cmsSheet.step.tab': 'Aba {tab}',
  'cmsSheet.step.tabTip': 'Para usar outra aba, abra-a no Google Sheets e copie o link de novo.',
  'cmsSheet.undo.replace': 'Substituir link da planilha',
} as const satisfies CatalogOf<MessageKey>;
