export function createCoalescedNotifier(
  notify: () => void,
  intervalMs: number,
): () => void {
  let lastNotifiedAt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  return () => {
    const wait = intervalMs - (Date.now() - lastNotifiedAt);
    if (wait <= 0) {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      lastNotifiedAt = Date.now();
      notify();
      return;
    }
    if (timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      lastNotifiedAt = Date.now();
      notify();
    }, wait);
  };
}
