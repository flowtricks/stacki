// The formatting process: main starts one Electron utility process per format (projectPrettier.ts,
// `formatInUtilityProcess`), in the project's folder, and stops it once it has answered or run past its time. The
// project's Prettier and its plugins run here, never in the main process. One job in, one reply out, both parsed.
import type { CodeFormatReply } from '../../../shared/ipc/codeIntel';
import { formatWithProjectPrettier, parseFormatJob } from './projectPrettier';

function reply(answer: CodeFormatReply): void {
  process.parentPort.postMessage(answer);
}

process.parentPort.on('message', (event: { readonly data: unknown }) => {
  let job;
  try {
    job = parseFormatJob(event.data);
  } catch (error: unknown) {
    reply({ kind: 'failed', message: error instanceof Error ? error.message : String(error) });
    return;
  }
  formatWithProjectPrettier(job).then(reply, (error: unknown) => {
    reply({ kind: 'failed', message: error instanceof Error ? error.message : String(error) });
  });
});
