import { describe, it, expect } from 'vitest';
import { getCopyUrl } from './inviteLink';

const shareUrl = 'https://example.test/e/ABC123';

describe('getCopyUrl', () => {
  it('copies the plain link when there is no preview cookie', () => {
    expect(getCopyUrl(shareUrl, '')).toBe(shareUrl);
    expect(getCopyUrl(shareUrl, 'theme=dark; other=1')).toBe(shareUrl);
  });

  it('adds the preview key when the gate cookie is present', () => {
    expect(getCopyUrl(shareUrl, 'pp=0123abcd')).toBe(`${shareUrl}?pp=0123abcd`);
    expect(getCopyUrl(shareUrl, 'theme=dark; pp=0123abcd; other=1')).toBe(
      `${shareUrl}?pp=0123abcd`,
    );
  });

  it('ignores cookies whose names merely end in "pp"', () => {
    expect(getCopyUrl(shareUrl, 'app=1; xpp=nope')).toBe(shareUrl);
  });
});
