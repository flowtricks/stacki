// The reading process as the app runs it: an Electron utility process with its own heap limit, so a hostile
// font file ends only that process (fontReader.ts). Electron's value is passed in, so this loads wherever tested.
import type { ForkOptions } from 'electron';
import { FONT_LIMITS } from '../../../shared/properties/fonts/fontLimits';
import { READER_SCRIPT, type ReaderChild } from './fontReader';

interface UtilityProcess {
  postMessage(message: unknown): void;
  on(event: 'message', listener: (message: unknown) => void): unknown;
  once(event: 'exit', listener: () => void): unknown;
  kill(): boolean;
}

export interface Utility {
  readonly fork: (module: string, args: string[], options: ForkOptions) => UtilityProcess;
}

export function utilityReaderChild(utility: Utility): ReaderChild {
  const child = utility.fork(READER_SCRIPT, [], {
    serviceName: 'Stacki font reader',
    // A utility process ignores the flag given bare; through `--js-flags` V8 takes it.
    execArgv: [`--js-flags=--max-old-space-size=${FONT_LIMITS.parseHeapMegabytesMax}`],
    stdio: 'ignore',
  });
  return {
    post: (message) => child.postMessage(message),
    onMessage: (listener) => {
      child.on('message', listener);
    },
    onExit: (listener) => {
      child.once('exit', listener);
    },
    kill: () => {
      child.kill();
    },
  };
}
