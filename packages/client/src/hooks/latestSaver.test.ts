import { describe, it, expect } from 'vitest';
import { createLatestSaver } from './latestSaver';

function setup() {
  const sent: string[] = [];
  const settle: { resolve: () => void; reject: (err: Error) => void }[] = [];
  const unsaved: (string | null)[] = [];
  const pick = createLatestSaver<string>(
    (value) => {
      sent.push(value);
      return new Promise<void>((resolve, reject) => settle.push({ resolve, reject }));
    },
    (value) => unsaved.push(value)
  );
  return { sent, settle, unsaved, pick };
}

describe('createLatestSaver', () => {
  it('holds a second pick until the first is saved, so they cannot arrive out of order', async () => {
    const { sent, settle, unsaved, pick } = setup();
    const done = pick('all');
    await pick('none');
    expect(sent).toEqual(['all']);

    settle[0].resolve();
    await expect.poll(() => sent).toEqual(['all', 'none']);
    // The newest pick stays highlighted throughout; the first save doesn't clear it.
    expect(unsaved).toEqual(['all', 'none']);

    settle[1].resolve();
    await done;
    expect(unsaved).toEqual(['all', 'none', null]);
  });

  it('sends only the newest of several waiting picks', async () => {
    const { sent, settle, pick } = setup();
    const done = pick('all');
    await pick('top');
    await pick('none');
    settle[0].resolve();
    await expect.poll(() => sent).toEqual(['all', 'none']);
    settle[1].resolve();
    await done;
  });

  it('clears the unsaved pick when saving fails, and accepts another', async () => {
    const { sent, settle, unsaved, pick } = setup();
    const failed = pick('all');
    settle[0].reject(new Error('offline'));
    await failed;
    expect(unsaved).toEqual(['all', null]);

    const retried = pick('all');
    settle[1].resolve();
    await retried;
    expect(sent).toEqual(['all', 'all']);
  });

  it('still sends a newer pick after an earlier one fails', async () => {
    const { sent, settle, pick } = setup();
    const done = pick('all');
    await pick('none');
    settle[0].reject(new Error('offline'));
    await expect.poll(() => sent).toEqual(['all', 'none']);
    settle[1].resolve();
    await done;
  });
});
