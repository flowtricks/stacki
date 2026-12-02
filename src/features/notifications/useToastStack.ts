import { useCallback, useEffect, useState } from 'react';
import { placeToast, toastsAfterSignal, type ToastNotice } from '../../ui/toastNotice';
import { subscribeToastSignals, toastTicket } from '../../ui/toastRelevance';
export { TOAST_LIMIT, type ToastNotice, type ToastKind } from '../../ui/toastNotice';

// Keep the newest notices visible and bound both mounted cards and their timers. A notice gives way to a newer one with
// the same words or key, and leaves by itself once what it says stops being true (toastRelevance.ts): the counts are read
// when the update runs, so a toast reported in the same batch as an event is judged against both.
export function useToastStack<Notice extends ToastNotice>() {
  const [notices, setNotices] = useState<readonly Notice[]>([]);
  const push = useCallback((notice: Notice) => {
    setNotices((current) => placeToast(current, notice, { now: toastTicket() }));
  }, []);
  const dismiss = useCallback((id: string) => {
    setNotices((current) => current.filter((notice) => notice.id !== id));
  }, []);
  useEffect(() => subscribeToastSignals((signal) => setNotices((current) => toastsAfterSignal(current, signal, { now: toastTicket() }))), []);
  return { notices, push, dismiss };
}
