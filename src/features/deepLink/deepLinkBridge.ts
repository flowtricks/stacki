// The renderer's calls about `stacki://` links (shared/ipc/deepLinkChannel.ts). Every reply is parsed before it
// reaches a component; a reply that is not the contract's shape is a failure, never trusted.
import { parseIpcPayload } from '../../../shared/ipc/ipcPayloads';
import type { Parser } from '../../../shared/core/boundary';
import type { Result } from '../../../shared/core/result';
import {
  parseDeepLinkMessage,
  parseDeepLinkMessages,
  parseDeepLinkOutcome,
  parseProjectOpenLink,
  type DeepLinkAnswer,
  type DeepLinkMessage,
} from '../../../shared/ipc/deepLinkChannel';
import { cleanError } from '../../lib/cleanError';

async function deepLinkRequest<Value>(parse: Parser<Value>, invoke: () => Promise<unknown>): Promise<Result<Value, string>> {
  try {
    return { ok: true, value: parse(await invoke()) };
  } catch (error: unknown) {
    return { ok: false, error: cleanError(error) };
  }
}

/** What waited while no page listened: the offer still up, and the newest notice. */
export function takeDeepLinks() {
  const payload = parseIpcPayload('deepLink:take', undefined);
  return deepLinkRequest(parseDeepLinkMessages, () => window.avb.takeDeepLinks(payload));
}

/** A message main sends while the page listens. */
export function subscribeDeepLinks(receive: (message: DeepLinkMessage) => void): () => void {
  return window.avb.onDeepLink((input) => receive(parseDeepLinkMessage(input)));
}

/** Open or Cancel for the offer main made; what happened. */
export function answerDeepLink(id: string, answer: DeepLinkAnswer) {
  const payload = parseIpcPayload('deepLink:answer', { id, answer });
  return deepLinkRequest(parseDeepLinkOutcome, () => window.avb.answerDeepLink(payload));
}

/** The open project's own link, landing on `page` when it is a page a link may name. */
export function readProjectOpenLink(page: string | undefined) {
  const payload = parseIpcPayload('deepLink:projectLink', page === undefined ? {} : { page });
  return deepLinkRequest(parseProjectOpenLink, () => window.avb.projectOpenLink(payload));
}
