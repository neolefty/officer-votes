import { describe, it, expect } from 'vitest';
import { StartRoundSchema, ROUND_NAME_MAX_LENGTH } from '@officer-election/shared';
import { defaultRevoteName } from './revoteName';

const PREFIX_LENGTH = 'Re-vote: '.length;

describe('defaultRevoteName', () => {
  it('lists the tied names when they fit', () => {
    expect(defaultRevoteName(['Ben', 'Cora'], 1)).toBe('Re-vote: Ben, Cora');
  });

  it('keeps the names at exactly the limit, and drops them one character later', () => {
    const fits = 'x'.repeat(ROUND_NAME_MAX_LENGTH - PREFIX_LENGTH);
    expect(defaultRevoteName([fits], 1)).toBe(`Re-vote: ${fits}`);
    expect(defaultRevoteName([fits + 'x'], 1)).toBe('Re-vote for 1 vacancy');
  });

  it('suggests a name the server accepts when many people are tied', () => {
    const names = Array.from({ length: 7 }, (_, i) => `Firstname Last${i}`);
    const office = defaultRevoteName(names, 2);
    expect(office).toBe('Re-vote for 2 vacancies');
    expect(StartRoundSchema.safeParse({ office }).success).toBe(true);
  });
});
