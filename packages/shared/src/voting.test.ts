import { describe, it, expect } from 'vitest';
import {
  countVotes,
  buildTallies,
  compareTallies,
  hasMajority,
  getMajorityThreshold,
  getOfficerMajority,
  getTopCandidates,
  selectWinners,
  getRoundVacancyCount,
  getNamesPerBallot,
  getRevoteNeeded,
} from './voting.js';

describe('countVotes', () => {
  it('returns an empty map for no votes', () => {
    expect(countVotes([])).toEqual(new Map());
  });

  it('counts votes per candidate', () => {
    const counts = countVotes([
      { candidateId: 'a' },
      { candidateId: 'b' },
      { candidateId: 'a' },
    ]);
    expect(counts.get('a')).toBe(2);
    expect(counts.get('b')).toBe(1);
  });

  it('counts abstentions under the null key', () => {
    const counts = countVotes([
      { candidateId: null },
      { candidateId: 'a' },
      { candidateId: null },
    ]);
    expect(counts.get(null)).toBe(2);
    expect(counts.get('a')).toBe(1);
  });
});

describe('countVotes with several names per ballot', () => {
  it('adds one vote for every name on a ballot, and one per abstention', () => {
    const counts = countVotes([
      { candidateId: 'a', additionalCandidateIds: ['b', 'c'] },
      { candidateId: 'b', additionalCandidateIds: ['c', 'd'] },
      { candidateId: 'c', additionalCandidateIds: null },
      { candidateId: null, additionalCandidateIds: null },
    ]);
    expect(counts).toEqual(new Map([['a', 1], ['b', 2], ['c', 3], ['d', 1], [null, 1]]));
  });
});

describe('getNamesPerBallot', () => {
  it.each([
    [1, 5, 1],
    [2, 5, 2],
    [3, 3, 3],
    [3, 2, 2], // fewer names than vacancies: every listed name
    [2, 0, 1],
  ])('%i vacancies, %i names listed → %i', (vacancies, listed, expected) => {
    expect(getNamesPerBallot(vacancies, listed)).toBe(expected);
  });
});

describe('buildTallies', () => {
  const names = new Map([
    ['a', 'Alice'],
    ['b', 'Bob'],
  ]);

  it('returns tallies sorted by count descending', () => {
    const counts = new Map<string | null, number>([
      ['a', 1],
      ['b', 3],
    ]);
    const tallies = buildTallies(counts, names);
    expect(tallies.map((t) => t.candidateId)).toEqual(['b', 'a']);
  });

  it('resolves candidate names from the lookup map', () => {
    const counts = new Map<string | null, number>([['a', 1]]);
    const tallies = buildTallies(counts, names);
    expect(tallies[0].candidateName).toBe('Alice');
  });

  it('uses "Unknown" for candidate IDs not in the lookup', () => {
    const counts = new Map<string | null, number>([['ghost', 1]]);
    const tallies = buildTallies(counts, names);
    expect(tallies[0].candidateName).toBe('Unknown');
  });

  it('represents abstentions with a null candidateName', () => {
    const counts = new Map<string | null, number>([[null, 2]]);
    const tallies = buildTallies(counts, names);
    expect(tallies[0]).toEqual({ candidateId: null, candidateName: null, count: 2 });
  });

  it('orders equal counts by name, abstain last, regardless of insertion order', () => {
    const forward = new Map<string | null, number>([
      [null, 1],
      ['b', 1],
      ['a', 1],
    ]);
    const backward = new Map<string | null, number>([
      ['a', 1],
      ['b', 1],
      [null, 1],
    ]);
    expect(buildTallies(forward, names).map((t) => t.candidateId)).toEqual(['a', 'b', null]);
    expect(buildTallies(backward, names).map((t) => t.candidateId)).toEqual(['a', 'b', null]);
  });

  it('breaks a tie between identical names by id, not insertion order', () => {
    const twins = new Map([
      ['x2', 'Sam'],
      ['x1', 'Sam'],
    ]);
    const counts = new Map<string | null, number>([
      ['x2', 1],
      ['x1', 1],
    ]);
    expect(buildTallies(counts, twins).map((t) => t.candidateId)).toEqual(['x1', 'x2']);
  });
});

describe('compareTallies', () => {
  it('ranks by count before name', () => {
    const tallies = [
      { candidateId: 'a', candidateName: 'Alice', count: 1 },
      { candidateId: 'z', candidateName: 'Zed', count: 2 },
    ];
    expect(tallies.sort(compareTallies).map((t) => t.candidateId)).toEqual(['z', 'a']);
  });
});

describe('hasMajority', () => {
  it('is false at exactly half', () => {
    expect(hasMajority(5, 10)).toBe(false);
  });

  it('is true above half', () => {
    expect(hasMajority(6, 10)).toBe(true);
  });

  it('handles odd bases (5/9 is majority)', () => {
    expect(hasMajority(5, 9)).toBe(true);
    expect(hasMajority(4, 9)).toBe(false);
  });
});

describe('getMajorityThreshold', () => {
  it('returns half + 1 for even bases', () => {
    expect(getMajorityThreshold(10)).toBe(6);
  });

  it('returns ceil-half for odd bases', () => {
    expect(getMajorityThreshold(9)).toBe(5);
  });
});

describe('getOfficerMajority', () => {
  const counts = (entries: [string | null, number][]) => new Map(entries);

  it('uses the body size as the base when it is set', () => {
    expect(getOfficerMajority(counts([['a', 3]]), 5)).toEqual({
      majorityBase: 5,
      topCount: 3,
      hasMajority: true,
      majorityThreshold: 3,
    });
    expect(getOfficerMajority(counts([['a', 3]]), 9)).toEqual({
      majorityBase: 9,
      topCount: 3,
      hasMajority: false,
      majorityThreshold: 5,
    });
  });

  it('falls back to votes cast, abstentions included, when no body size is set', () => {
    for (const unset of [null, undefined]) {
      expect(getOfficerMajority(counts([['a', 2], ['b', 1], [null, 1]]), unset)).toEqual({
        majorityBase: 4,
        topCount: 2,
        hasMajority: false,
        majorityThreshold: 3,
      });
    }
  });

  it('never counts abstentions toward a majority', () => {
    // 3 abstentions outnumber the 2 votes for a name, but nobody is elected.
    const result = getOfficerMajority(counts([[null, 3], ['a', 2]]), null);
    expect(result.topCount).toBe(2);
    expect(result.hasMajority).toBe(false);
  });

  it('reports no majority when only abstentions or no votes were cast', () => {
    expect(getOfficerMajority(counts([[null, 4]]), null).hasMajority).toBe(false);
    expect(getOfficerMajority(counts([]), null)).toEqual({
      majorityBase: 0,
      topCount: 0,
      hasMajority: false,
      majorityThreshold: 1,
    });
  });

  it('exactly half is not a majority', () => {
    expect(getOfficerMajority(counts([['a', 2], ['b', 2]]), null).hasMajority).toBe(false);
    expect(getOfficerMajority(counts([['a', 4]]), 8).hasMajority).toBe(false);
  });

  it('a tie is never a majority, even when votes cast exceed the body size', () => {
    // 2 is more than half of 3, but two names have it.
    expect(getOfficerMajority(counts([['a', 2], ['b', 2]]), 3).hasMajority).toBe(false);
    expect(getOfficerMajority(counts([['c', 1], ['a', 2], ['b', 2]]), 3).hasMajority).toBe(false);
    // A tie below the most votes, or with abstentions, doesn't matter.
    expect(getOfficerMajority(counts([['b', 1], ['c', 1], ['a', 2]]), 3).hasMajority).toBe(true);
    expect(getOfficerMajority(counts([[null, 2], ['a', 2]]), 3).hasMajority).toBe(true);
  });
});

describe('getTopCandidates', () => {
  it('returns the candidates tied at the highest count', () => {
    const top = getTopCandidates([
      { candidateId: 'a', candidateName: 'A', count: 3 },
      { candidateId: 'b', candidateName: 'B', count: 3 },
      { candidateId: 'c', candidateName: 'C', count: 1 },
    ]);
    expect(top.map((t) => t.candidateId)).toEqual(['a', 'b']);
  });

  it('excludes abstentions from being "top"', () => {
    const top = getTopCandidates([
      { candidateId: null, candidateName: null, count: 5 },
      { candidateId: 'a', candidateName: 'A', count: 1 },
    ]);
    expect(top).toEqual([{ candidateId: 'a', candidateName: 'A', count: 1 }]);
  });

  it('returns [] when there are no non-abstention votes', () => {
    const top = getTopCandidates([{ candidateId: null, candidateName: null, count: 3 }]);
    expect(top).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// selectWinners — by-election winner selection
// ---------------------------------------------------------------------------

describe('selectWinners', () => {
  const tally = (id: string, count: number) => ({
    candidateId: id,
    candidateName: id.toUpperCase(),
    count,
  });
  const abstain = (count: number) => ({
    candidateId: null,
    candidateName: null,
    count,
  });

  it('throws if vacancyCount < 1', () => {
    expect(() => selectWinners([], 0)).toThrow();
  });

  describe('no_votes outcome', () => {
    it('returns no_votes for an empty tallies array', () => {
      expect(selectWinners([], 1)).toEqual({ outcome: 'no_votes' });
    });

    it('returns no_votes when only abstentions were cast', () => {
      expect(selectWinners([abstain(5)], 1)).toEqual({ outcome: 'no_votes' });
    });

    it('returns no_votes when all candidate counts are zero', () => {
      // Defensive: shouldn't normally happen, but cover the input.
      expect(selectWinners([tally('a', 0), tally('b', 0)], 1)).toEqual({ outcome: 'no_votes' });
    });
  });

  describe('single vacancy (v1)', () => {
    it('returns decisive when the top candidate is alone', () => {
      const result = selectWinners([tally('a', 5), tally('b', 3)], 1);
      expect(result).toEqual({
        outcome: 'decisive',
        winners: [tally('a', 5)],
      });
    });

    it('ignores abstentions when picking the winner', () => {
      const result = selectWinners([abstain(10), tally('a', 5), tally('b', 3)], 1);
      expect(result).toEqual({
        outcome: 'decisive',
        winners: [tally('a', 5)],
      });
    });

    it('does not assume input is pre-sorted', () => {
      const result = selectWinners([tally('a', 1), tally('b', 7), tally('c', 4)], 1);
      expect(result).toEqual({
        outcome: 'decisive',
        winners: [tally('b', 7)],
      });
    });

    it('returns a tie when the top is shared by 2+ candidates', () => {
      const result = selectWinners([tally('a', 4), tally('b', 4), tally('c', 1)], 1);
      expect(result).toEqual({
        outcome: 'tie',
        decisiveWinners: [],
        tiedCandidates: [tally('a', 4), tally('b', 4)],
        seatsContested: 1,
      });
    });

    it('returns a tie across 3-way top', () => {
      const result = selectWinners([tally('a', 2), tally('b', 2), tally('c', 2)], 1);
      expect(result.outcome).toBe('tie');
      if (result.outcome === 'tie') {
        expect(result.tiedCandidates).toHaveLength(3);
        expect(result.decisiveWinners).toEqual([]);
        expect(result.seatsContested).toBe(1);
      }
    });
  });

  describe('multi-vacancy (v2-ready)', () => {
    it('returns decisive when the top N are all clear', () => {
      const result = selectWinners(
        [tally('a', 9), tally('b', 7), tally('c', 5), tally('d', 1)],
        3
      );
      expect(result).toEqual({
        outcome: 'decisive',
        winners: [tally('a', 9), tally('b', 7), tally('c', 5)],
      });
    });

    it('returns decisive when there are exactly N candidates with votes', () => {
      const result = selectWinners([tally('a', 3), tally('b', 1)], 2);
      expect(result).toEqual({
        outcome: 'decisive',
        winners: [tally('a', 3), tally('b', 1)],
      });
    });

    it('returns decisive when fewer candidates than seats received votes', () => {
      const result = selectWinners([tally('a', 3)], 3);
      expect(result).toEqual({
        outcome: 'decisive',
        winners: [tally('a', 3)],
      });
    });

    it('returns a tie at the cutoff with some seats already decided', () => {
      // 2 seats; A wins outright (5); B, C tied at 3 for the second seat.
      const result = selectWinners([tally('a', 5), tally('b', 3), tally('c', 3)], 2);
      expect(result).toEqual({
        outcome: 'tie',
        decisiveWinners: [tally('a', 5)],
        tiedCandidates: [tally('b', 3), tally('c', 3)],
        seatsContested: 1,
      });
    });

    it('returns a tie covering multiple contested seats', () => {
      // 3 seats; A wins (10); B, C, D tied at 4 for the remaining 2 seats.
      const result = selectWinners(
        [tally('a', 10), tally('b', 4), tally('c', 4), tally('d', 4), tally('e', 1)],
        3
      );
      expect(result).toEqual({
        outcome: 'tie',
        decisiveWinners: [tally('a', 10)],
        tiedCandidates: [tally('b', 4), tally('c', 4), tally('d', 4)],
        seatsContested: 2,
      });
    });

    it('returns a tie with zero decisive winners (everyone tied)', () => {
      const result = selectWinners([tally('a', 3), tally('b', 3), tally('c', 3)], 2);
      expect(result).toEqual({
        outcome: 'tie',
        decisiveWinners: [],
        tiedCandidates: [tally('a', 3), tally('b', 3), tally('c', 3)],
        seatsContested: 2,
      });
    });
  });
});

// ---------------------------------------------------------------------------
// getRoundVacancyCount + re-vote selection
// ---------------------------------------------------------------------------

describe('getRoundVacancyCount', () => {
  it('uses the round’s own count when it has one (a re-vote)', () => {
    expect(getRoundVacancyCount(1, 3)).toBe(1);
    expect(getRoundVacancyCount(2, 3)).toBe(2);
  });

  it('falls back to the election’s count for rounds without one', () => {
    expect(getRoundVacancyCount(null, 3)).toBe(3);
  });

  it('defaults to 1 when neither is set', () => {
    expect(getRoundVacancyCount(null, null)).toBe(1);
  });
});

describe('selectWinners for a re-vote (count = vacancies still open)', () => {
  const tally = (id: string, count: number) => ({
    candidateId: id,
    candidateName: id.toUpperCase(),
    count,
  });
  const abstain = (count: number) => ({ candidateId: null, candidateName: null, count });

  it('elects only the name with more votes for the one open vacancy', () => {
    // 3 vacancies; round 1 elected two and left C and D tied for the third.
    const tallies = [tally('c', 3), tally('d', 2)];
    expect(selectWinners(tallies, getRoundVacancyCount(1, 3))).toEqual({
      outcome: 'decisive',
      winners: [tally('c', 3)],
    });
    // The bug: counting against the election's 3 vacancies elects both.
    expect(selectWinners(tallies, 3)).toEqual({
      outcome: 'decisive',
      winners: [tally('c', 3), tally('d', 2)],
    });
  });

  it('a re-vote that ties again contests the same vacancy', () => {
    expect(selectWinners([tally('c', 2), tally('d', 2)], 1)).toEqual({
      outcome: 'tie',
      decisiveWinners: [],
      tiedCandidates: [tally('c', 2), tally('d', 2)],
      seatsContested: 1,
    });
  });

  it('two open vacancies: one elected outright, the other tied again', () => {
    const result = selectWinners([tally('c', 4), tally('d', 2), tally('e', 2)], 2);
    expect(result).toEqual({
      outcome: 'tie',
      decisiveWinners: [tally('c', 4)],
      tiedCandidates: [tally('d', 2), tally('e', 2)],
      seatsContested: 1,
    });
  });

  it('a name with zero votes is not elected', () => {
    expect(selectWinners([tally('c', 5), tally('d', 0)], 1)).toEqual({
      outcome: 'decisive',
      winners: [tally('c', 5)],
    });
  });

  it('abstentions do not take or block the open vacancy', () => {
    expect(selectWinners([abstain(6), tally('c', 2), tally('d', 1)], 1)).toEqual({
      outcome: 'decisive',
      winners: [tally('c', 2)],
    });
  });
});

describe('getRevoteNeeded', () => {
  const t = (id: string, count: number) => ({ candidateId: id, candidateName: id, count });

  it('after a tie: those tied, for the vacancies still open', () => {
    const selection = selectWinners([t('a', 3), t('b', 1), t('c', 1)], 2);
    expect(getRevoteNeeded(selection, null, 2)).toEqual({
      candidateIds: ['b', 'c'],
      vacancyCount: 1,
    });
  });

  it('repeats a re-vote that drew no votes, but not a first round', () => {
    const none = selectWinners([], 1);
    expect(getRevoteNeeded(none, ['b', 'c'], 1)).toEqual({ candidateIds: ['b', 'c'], vacancyCount: 1 });
    expect(getRevoteNeeded(none, null, 2)).toBeNull();
  });

  it('is null when everyone was elected outright', () => {
    expect(getRevoteNeeded(selectWinners([t('b', 2), t('c', 1)], 1), ['b', 'c'], 1)).toBeNull();
  });
});
