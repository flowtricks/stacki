// Brazilian Portuguese `configServer` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configServer';

export const messages = {
  'configServer.actionBodySize': 'Maior requisição de formulário ou ação',
  'configServer.actionBodySizeHelp': 'O máximo de dados, em bytes, que um formulário ou ação pode enviar a uma página gerada sob demanda. O padrão é 1 MB.',
  'configServer.allowedDomains': 'Hosts de encaminhamento permitidos',
  'configServer.allowedDomainsHelp': 'Hosts que um proxy na frente do seu site pode citar ao encaminhar requisições. Escritos como código.',
  'configServer.allowedHosts': 'Endereços de prévia permitidos',
  'configServer.allowedHostsHelp':
    'Outros nomes pelos quais a prévia pode ser aberta, como mysite.test. Necessário quando um túnel ou proxy encaminha para ela.',
  'configServer.csp': 'Content Security Policy', // same
  'configServer.cspHelp': 'Adiciona uma política que diz aos navegadores quais scripts e estilos podem rodar. Políticas detalhadas são escritas como código.',
  'configServer.envSchemaHelp': 'As variáveis de ambiente que o seu site espera, pelo nome. Tipos e valores ficam no código e nos arquivos .env.',
  'configServer.headers': 'Cabeçalhos da prévia',
  'configServer.headersHelp': 'Cabeçalhos HTTP extras que a prévia envia com cada página. Escritos como código.',
  'configServer.islandBodySize': 'Maior requisição de server island',
  'configServer.islandBodySizeHelp': 'O máximo de dados, em bytes, que uma server island pode devolver. O padrão é 1 MB.',
  'configServer.open': 'Abrir uma aba do navegador',
  'configServer.openHelp': 'Abre o navegador quando o servidor do próprio Astro inicia. A prévia do Stacki não precisa disso.',
  'configServer.toolbarPlacement': 'Posição da barra de ferramentas',
  'configServer.toolbarPlacement.center': 'Embaixo, no centro',
  'configServer.toolbarPlacement.left': 'Embaixo, à esquerda',
  'configServer.toolbarPlacement.right': 'Embaixo, à direita',
  'configServer.toolbarPlacementHelp': 'Onde fica a barra de ferramentas do Astro na prévia.',
  'configServer.validateSecrets': 'Verificar segredos ao iniciar',
  'configServer.validateSecretsHelp': 'Verifica se as variáveis secretas existem quando o site inicia, e não só quando uma página as usa.',
} as const satisfies CatalogOf<MessageKey>;
