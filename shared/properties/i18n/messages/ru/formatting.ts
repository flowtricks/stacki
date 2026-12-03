// Russian `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.addAstroSupport': 'Добавить поддержку Astro в Prettier',
  'formatting.action.format': 'Форматировать',
  'formatting.action.formatWith': 'Форматировать через {formatter}',
  'formatting.astro.added': 'Теперь Prettier форматирует файлы .astro.',
  'formatting.astro.adding': 'Добавление поддержки Astro в Prettier…',
  'formatting.astro.copy': 'Копировать строки',
  'formatting.astro.failed': 'Stacki не смог добавить поддержку Astro в Prettier.',
  'formatting.astro.failedDetail': 'Stacki не смог добавить поддержку Astro в Prettier: {detail}',
  'formatting.astro.manualBody':
    'Эта конфигурация Prettier написана в виде кода, поэтому Stacki оставляет её вам. Добавьте в неё эти строки и отформатируйте снова.',
  'formatting.astro.manualTitle': 'Добавьте эти строки в {file}',
  'formatting.choice.none': 'Без форматировщика',
  'formatting.choice.notInstalled': 'Не установлен в этом проекте',
  'formatting.choice.project': 'Из этого проекта',
  'formatting.choice.projectDetected': 'Из этого проекта ({formatter})',
  'formatting.choice.projectNothing': 'Из этого проекта (не найден)',
  'formatting.create.label': 'Форматировщик',
  'formatting.error.busy': 'Другое форматирование ещё выполняется. Повторите чуть позже.',
  'formatting.error.failed': '{formatter} не смог отформатировать этот код.',
  'formatting.error.failedDetail': '{formatter} не смог отформатировать этот код: {detail}',
  'formatting.error.nodeMissing': 'Node.js не найден, поэтому форматировщик не удалось запустить.',
  'formatting.error.outputInvalid': '{formatter} вернул не код, поэтому ничего не изменено.',
  'formatting.error.outputTooLarge': '{formatter} вернул больше текста, чем принимает Stacki, поэтому ничего не изменено.',
  'formatting.error.timeout': '{formatter} работал дольше 10 секунд и был остановлен.',
  'formatting.formatterFallback': 'Форматировщик',
  'formatting.reason.astroSupport': 'Prettier нужен плагин Astro, чтобы форматировать файлы .astro.',
  'formatting.reason.failedInfo': 'Stacki не смог прочитать форматировщик этого проекта.',
  'formatting.reason.noProject': 'Откройте проект, чтобы отформатировать его код.',
  'formatting.reason.nothing': 'В этом проекте нет форматировщика. Выберите его в Настройки > Настройки редактора.',
  'formatting.reason.notInstalled': '{formatter} не установлен в этом проекте. Установите его и повторите.',
  'formatting.reason.other': 'Этот проект форматируется через {formatter}, который Stacki пока не умеет запускать.',
  'formatting.reason.reading': 'Проверка форматировщика этого проекта…',
  'formatting.reason.setting': 'Форматирование отключено для этого проекта в Настройки > Настройки редактора.',
  'formatting.reason.unhosted': 'Форматирование работает в приложении Stacki с собственным форматировщиком проекта.',
  'formatting.reason.unsupported': '{formatter} не форматирует файлы {extension}.',
  'formatting.reason.unsupportedFile': '{formatter} не форматирует этот код.',
  'formatting.settings.formatOnSave.info':
    'Форматирует файл в редакторе файлов при каждом сохранении. Если форматирование не удалось, файл сохраняется как набран.',
  'formatting.settings.formatOnSave.label': 'Форматировать при сохранении',
  'formatting.settings.formatter.info':
    'Форматирует код форматировщиком, установленным в этом проекте, с его собственными настройками. Сочетание клавиш: {shortcut}.',
  'formatting.settings.formatter.label': 'Форматировщик',
  'formatting.settings.noProject': 'Откройте проект, чтобы выбрать его форматировщик.',
  'formatting.settings.saveFailed': 'Stacki не смог сохранить настройку форматировщика.',
  'formatting.settings.unreadable':
    'Настройку форматировщика проекта не удалось прочитать, поэтому действуют значения по умолчанию. Изменение здесь заменит её.',
} as const satisfies CatalogOf<MessageKey>;
