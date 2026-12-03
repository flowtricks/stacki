// What a failure says to the person or client that asked. An `Error`'s message is a sentence written for that reader;
// `String(error)` is not: on a thrown object it can carry whatever the object prints, a stack trace included. Anything
// thrown that is not an `Error` is answered with the caller's own fallback sentence and never printed.

import { assert } from './assert';

/** The error's own message when it has one, otherwise the fallback. Never the stack, never a printed object. */
export function errorMessage(error: unknown, fallback: string): string {
  assert(fallback.length > 0, 'errorMessage: the fallback is a sentence');
  if (error instanceof Error) {
    if (error.message.length > 0) {
      return error.message;
    }
    return fallback;
  }
  return fallback;
}
