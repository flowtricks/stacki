// The canvas's fast lane from the app (src/editor/canvasQuery.ts, openCanvasChannel): a MessagePort
// the app hands this document once it loads. Why a port: the app's window.postMessage to this frame
// leaves only when the app's task ends, which is after React has rendered the whole editor for the
// edit; a port message leaves at once. What arrives is dispatched on this window as the message
// event it would have been, from the app's window, so every listener here reads it unchanged.
//
// One port at a time: a newer handover replaces the one before (the app opens one per load).

const CHANNEL_TYPE = 'avb:canvas-channel';

export function listenForAppChannel(): void {
  let current: MessagePort | undefined;
  window.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.source !== window.parent) {
      return;
    }
    const data = event.data;
    if (typeof data !== 'object' || data === null || !('type' in data) || data.type !== CHANNEL_TYPE) {
      return;
    }
    const port = event.ports[0];
    if (port === undefined) {
      return;
    }
    current?.close();
    current = port;
    port.onmessage = (message: MessageEvent<unknown>) => {
      if (current !== port) {
        return; // Replaced: the app speaks on the newer port.
      }
      const source = window.parent;
      window.dispatchEvent(new MessageEvent('message', { data: message.data, source }));
    };
  });
}
