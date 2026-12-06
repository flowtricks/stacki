// Italian `lintBuild` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/lintBuild';

export const messages = {
  'lintBuild.done.lighthouseOff': 'Script Lighthouse CI rimosso',
  'lintBuild.done.lighthouseOn': 'Script Lighthouse CI aggiunto',
  'lintBuild.done.off': '{tool} non viene più eseguito quando il sito viene compilato',
  'lintBuild.done.on': '{tool} ora viene eseguito quando il sito viene compilato',
  'lintBuild.lighthouse.line':
    'Lighthouse CI richiede un sito compilato, un server e Chrome, che la build di un host di solito non ha, quindi non viene mai eseguito nella build. Questo aggiunge uno script che la tua CI può eseguire.',
  'lintBuild.lighthouse.locked': 'Lo script {script} esegue già Lighthouse CI. Modificalo in package.json.',
  'lintBuild.lighthouse.on': 'La tua CI può eseguire:',
  'lintBuild.lighthouse.switch': 'Aggiungi uno script Lighthouse CI per la tua CI',
  'lintBuild.lighthouse.title': 'Script per la tua CI',
  'lintBuild.line': 'Ferma la build quando un audit impostato su Errore è in errore. Gli avvisi vengono mostrati ma non la fermano.',
  'lintBuild.locked': '{tool} viene eseguito tramite lo script {script}, che potrebbe fare di più. Modificalo in package.json.',
  'lintBuild.lockedDirect': 'Lo script build esegue {tool} da solo. Modificalo in package.json.',
  'lintBuild.manual.addScript': 'Aggiungi questo a "scripts" in package.json:',
  'lintBuild.manual.complex': 'Il tuo script build è più di semplici comandi uniti da &&, quindi Stacki non lo modificherà. Aggiungi {tool} tu stesso.',
  'lintBuild.manual.noBuild': 'package.json non ha uno script build, quindi non c’è nulla a cui aggiungere {tool}.',
  'lintBuild.manual.runFirst': 'Poi inizia lo script build con questo, seguito da &&:',
  'lintBuild.on': 'La build esegue prima questo:',
  'lintBuild.onDirect': 'Lo script build esegue {tool} da solo.',
  'lintBuild.onPrebuild': 'npm esegue {tool} prima di ogni build, dallo script prebuild. Modificalo in package.json.',
  'lintBuild.openAudits': 'Apri Audit',
  'lintBuild.partly.preScript':
    'Solo lo script prebuild esegue {tool}, e {manager} salta gli script pre. Attiva questa opzione per eseguirlo nella build stessa.',
  'lintBuild.partly.scriptMissing':
    'La build esegue lo script {script}, ma package.json non ha uno script con questo nome. Attiva questa opzione per aggiungerlo.',
  'lintBuild.plan.kept.changed': 'Lo script {script} resta: è stato modificato dopo che Stacki l’ha aggiunto.',
  'lintBuild.plan.kept.used': 'Lo script {script} resta: un altro script lo esegue ancora.',
  'lintBuild.plan.lighthouseOffTitle': 'Rimuovi lo script Lighthouse CI',
  'lintBuild.plan.lighthouseOnTitle': 'Aggiungi uno script Lighthouse CI',
  'lintBuild.plan.lighthouseSummary': 'Cambiano solo gli script in package.json. Nulla lo esegue finché non lo fa la tua CI.',
  'lintBuild.plan.off': 'Disattiva',
  'lintBuild.plan.offSummary': 'Lo script build torna com’era, e gli script aggiunti da Stacki vengono rimossi.',
  'lintBuild.plan.offTitle': 'Smetti di eseguire {tool} quando il sito viene compilato',
  'lintBuild.plan.on': 'Attiva',
  'lintBuild.plan.onSummary': 'Cambiano solo gli script in package.json. Una build si ferma quando un audit impostato su Errore è in errore.',
  'lintBuild.plan.onTitle': 'Esegui {tool} quando il sito viene compilato',
  'lintBuild.stopped': {
    one: 'La build si è fermata: {count} audit impostato su Errore è in errore. {findings}',
    other: 'La build si è fermata: {count} audit impostati su Errore sono in errore. {findings}',
  },
  'lintBuild.stoppedMore': { one: 'e altri {count}', other: 'e altri {count}' },
  'lintBuild.switch': 'Esegui {tool} quando il sito viene compilato',
  'lintBuild.title': 'Esegui quando il sito viene compilato',
  'lintBuild.unavailable.configError': 'Correggi prima la configurazione di {tool}.',
  'lintBuild.unavailable.noConfig': 'Aggiungi prima degli audit a {tool}.',
  'lintBuild.unavailable.noPackageJson': 'Questo progetto non ha un package.json a cui aggiungere il passaggio.',
  'lintBuild.unavailable.notInstalled': 'Installa prima {tool}.',
} as const satisfies CatalogOf<MessageKey>;
