import { useEffect } from 'react';
import { STYLE_FILES_CHANGED } from '../settings/styleTransport';
import { astroChangeMessages, parseAstroFileChanges } from '../../../vendor/stacki/shared/properties/astroFileChanges';

export function useAstroFileNotifications(report: (message: unknown) => void, refresh: () => void, reconcile: () => void, active = true) {
  useEffect(() => {
    // A paused editor holds no stream: an open stream counts as activity, so the container would never sleep.
    if (!active) {
      return;
    }
    const events = new EventSource('/studio/api/astro-events');
    // Opening or reconnecting the stream catches changes made while disconnected.
    events.onopen = () => {
      reconcile();
      window.dispatchEvent(new Event(STYLE_FILES_CHANGED));
    };
    events.addEventListener('style-files-changed', () => {
      window.dispatchEvent(new Event(STYLE_FILES_CHANGED));
    });
    events.addEventListener('project-changed', () => {
      refresh();
      window.dispatchEvent(new Event('studio:source-updated'));
    });
    events.addEventListener('assets-changed', () => {
      window.dispatchEvent(new Event('studio:assets-changed'));
    });
    events.onmessage = (event: MessageEvent<unknown>) => {
      if (typeof event.data !== 'string') {
        return;
      }
      const input: unknown = JSON.parse(event.data);
      const changes = parseAstroFileChanges(input);
      for (const message of astroChangeMessages(changes)) {
        report(message);
      }
      refresh();
    };
    return () => events.close();
  }, [report, refresh, reconcile, active]);
}
