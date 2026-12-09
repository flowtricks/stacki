// A proxied response whose browser left before it was returned must still be released.
//
// Why: `@cloudflare/containers` (0.3.7) counts a proxied request as in flight until its body has been piped to a
// reader, and renews the idle timer while that count is above zero. When the browser is gone before the response
// is returned (a closed tab, a reload, a navigation while the editor loads), nobody reads or cancels the body, the
// pipe never settles, the count never falls, and the container never sleeps: it bills around the clock
// (flowtricks/stacki#145, cloudflare/containers#241 and #242). Cancelling the unread body settles the pipe.
//
// The abort reaches the Durable Object only with the `enable_request_signal` compatibility flag (on by default from
// compatibility date 2026-11-17): without it `signal` never aborts and this does nothing.

/**
 * Cancels `response`'s body when `signal` says the client is gone and no one has started reading it, now or later.
 * A body already being read (locked) is the runtime's: it cancels it itself when the client disconnects.
 */
export function releaseAbandonedResponse(signal: AbortSignal, response: Response): Response {
  const body = response.body;
  if (body === null) {
    return response;
  }
  const release = () => {
    if (body.locked) {
      return;
    }
    // Cancel rejects only when the stream is already errored, which settles the pipe just the same.
    body.cancel('The client disconnected').catch(() => undefined);
  };
  if (signal.aborted) {
    release();
  } else {
    signal.addEventListener('abort', release, { once: true });
  }
  return response;
}
