/**
 * Saves picks one at a time, so they reach the server in the order they were
 * made. A pick made while another is saving waits its turn; if several wait,
 * only the newest is sent.
 *
 * `onUnsaved` reports the newest pick not yet saved, and null once every save
 * has settled. `save` handles its own errors; a rejection is ignored here.
 */
export function createLatestSaver<T>(
  save: (value: T) => Promise<void>,
  onUnsaved: (value: T | null) => void
): (value: T) => Promise<void> {
  let waiting: { value: T } | null = null;
  let saving = false;

  return async (value) => {
    waiting = { value };
    onUnsaved(value);
    if (saving) return;

    saving = true;
    while (waiting) {
      const next: { value: T } = waiting;
      waiting = null;
      try {
        await save(next.value);
      } catch {
        // Reported by `save`; carry on with any newer pick.
      }
    }
    saving = false;
    onUnsaved(null);
  };
}
