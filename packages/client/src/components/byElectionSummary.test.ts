import { describe, it, expect } from 'vitest';
import type {
  Candidate,
  DisclosureLevel,
  ElectionState,
  Round,
  RoundLogEntry,
  WinnerSelection,
} from '@officer-election/shared';
import { makeByElectionState, makeCandidate, makeRound, makeState } from '../test/fixtures';
import { getByElectionSummary } from './byElectionSummary';

const CANDIDATES = ['A', 'B', 'C', 'E', 'F'].map((id) => makeCandidate(id));
const tallies = (ids: string[]) =>
  ids.map((id) => ({ candidateId: id, candidateName: id, count: 1 }));
const names = (ids: string[]) => ids.map((id) => ({ id, name: id }));

const elects = (...ids: string[]): WinnerSelection => ({ outcome: 'decisive', winners: tallies(ids) });
const ties = (elected: string[], tied: string[], seatsContested: number): WinnerSelection => ({
  outcome: 'tie',
  decisiveWinners: tallies(elected),
  tiedCandidates: tallies(tied),
  seatsContested,
});
const NO_VOTES: WinnerSelection = { outcome: 'no_votes' };

const revoteOf = (ids: string[], vacancyCount: number): Partial<Round> => ({
  eligibleCandidateIds: ids,
  vacancyCount,
});

function makeRoundOf(round: Partial<Round>): Round {
  return makeRound({ electionType: 'by_election', ...round });
}

/** A shared round of an election with 3 vacancies, as the server logs it. */
function shared(
  selection: WinnerSelection,
  overrides: Partial<Round> = {},
  disclosureLevel: DisclosureLevel = 'top'
): RoundLogEntry {
  const round = makeRoundOf({ status: 'revealed', disclosureLevel, ...overrides });
  const vacancyCount = round.vacancyCount ?? 3;
  return {
    round,
    result:
      disclosureLevel === 'none'
        ? null
        : { electionType: 'by_election', round, tallies: [], totalVotes: 4, selection, vacancyCount },
  };
}

const cancelled = (overrides: Partial<Round> = {}): RoundLogEntry => ({
  round: makeRoundOf({ status: 'cancelled', ...overrides }),
  result: null,
});

/** Rounds are given oldest first; the server's log is newest first. */
function summarize(
  rounds: RoundLogEntry[],
  overrides: Partial<ElectionState> = {},
  candidates: Candidate[] = CANDIDATES
) {
  return getByElectionSummary(
    makeByElectionState(candidates, { roundLog: [...rounds].reverse(), ...overrides })
  );
}

// 3 vacancies: A is elected; C, E and F tie for the other two.
const FIRST = shared(ties(['A'], ['C', 'E', 'F'], 2));
const REVOTE_1 = revoteOf(['C', 'E', 'F'], 2);
const REVOTE_2 = revoteOf(['E', 'F'], 1);
const SECOND = shared(ties(['C'], ['E', 'F'], 1), REVOTE_1);
const THIRD = shared(elects('E'), REVOTE_2);

const AFTER_FIRST = {
  elected: names(['A']),
  soFar: true,
  vacancies: { total: 3, open: 2, tied: names(['C', 'E', 'F']) },
};
const AFTER_SECOND = {
  elected: names(['A', 'C']),
  soFar: true,
  vacancies: { total: 3, open: 1, tied: names(['E', 'F']) },
};

describe('getByElectionSummary', () => {
  it('combines the first round and its re-votes, in the order people were elected', () => {
    expect(summarize([FIRST, SECOND])).toEqual(AFTER_SECOND);
    expect(summarize([FIRST, SECOND, THIRD])).toEqual({
      elected: names(['A', 'C', 'E']),
      soFar: false,
      vacancies: { total: 3, open: 0, tied: [] },
    });
  });

  it('is absent before any round, and when one round says everything', () => {
    expect(summarize([])).toBeNull();
    expect(summarize([FIRST])).toBeNull();
    expect(summarize([shared(elects('A', 'B', 'C'))])).toBeNull();
  });

  it('shows the standing so far while a re-vote is open or awaits sharing', () => {
    expect(summarize([FIRST], { currentRound: makeRoundOf(REVOTE_1) })).toEqual(AFTER_FIRST);
    expect(
      summarize([FIRST, SECOND], { pendingRound: makeRoundOf({ ...REVOTE_2, status: 'closed' }) })
    ).toEqual(AFTER_SECOND);
  });

  it('ignores cancelled rounds', () => {
    expect(summarize([FIRST, cancelled(REVOTE_1)])).toBeNull();
    expect(summarize([FIRST, SECOND, cancelled(REVOTE_2)])).toEqual(AFTER_SECOND);
    // A cancelled fresh round does not start over.
    expect(summarize([FIRST, SECOND, cancelled()])).toEqual(AFTER_SECOND);
  });

  it('starts over with a fresh round', () => {
    const fresh = shared(ties(['B', 'F'], ['A', 'C'], 1));
    expect(summarize([FIRST, SECOND], { currentRound: makeRoundOf({}) })).toBeNull();
    expect(
      summarize([FIRST, SECOND], { pendingRound: makeRoundOf({ status: 'closed' }) })
    ).toBeNull();
    expect(summarize([FIRST, SECOND, fresh])).toBeNull();
    expect(summarize([FIRST, SECOND, fresh, shared(elects('C'), revoteOf(['A', 'C'], 1))])).toEqual({
      elected: names(['B', 'F', 'C']),
      soFar: false,
      vacancies: { total: 3, open: 0, tied: [] },
    });
  });

  it('counts vacancies left open by a round that elected fewer people without a tie', () => {
    expect(summarize([FIRST, shared(elects('C'), REVOTE_1)])).toEqual({
      elected: names(['A', 'C']),
      soFar: true,
      vacancies: { total: 3, open: 1, tied: [] },
    });
  });

  it('is absent when the rounds elected more people than there are vacancies', () => {
    // A re-vote without a stored vacancy count is scored for all 3 vacancies.
    const overfull = shared(elects('C', 'E', 'F'), { ...REVOTE_1, vacancyCount: null });
    expect(summarize([FIRST, overfull])).toBeNull();
  });

  it('keeps the tie when a re-vote drew no votes', () => {
    expect(summarize([FIRST, shared(NO_VOTES, REVOTE_1)])).toEqual(AFTER_FIRST);
  });

  it('works without counts (top_no_count) and with the full tally (all)', () => {
    for (const level of ['top_no_count', 'all'] as const) {
      expect(
        summarize([
          shared(ties(['A'], ['C', 'E', 'F'], 2), {}, level),
          shared(ties(['C'], ['E', 'F'], 1), REVOTE_1, level),
        ])
      ).toEqual(AFTER_SECOND);
    }
  });

  it('still names someone removed from the list after being elected or tied', () => {
    const removed = CANDIDATES.map((c) =>
      c.id === 'A' || c.id === 'F' ? { ...c, removedAt: 1700000000000 } : c
    );
    expect(summarize([FIRST, SECOND], {}, removed)).toEqual(AFTER_SECOND);
  });

  describe('with a round that was not shared', () => {
    const hidden = (round: Partial<Round> = {}) => shared(NO_VOTES, round, 'none');

    it('gives only the names from shared rounds, and no count or tie', () => {
      // toEqual on the whole summary: nothing else about the hidden round is there.
      expect(summarize([FIRST, hidden(REVOTE_1), THIRD])).toEqual({
        elected: names(['A', 'E']),
        soFar: false,
        vacancies: null,
      });
      expect(summarize([FIRST, hidden(REVOTE_1)])).toEqual({
        elected: names(['A']),
        soFar: false,
        vacancies: null,
      });
      expect(summarize([hidden(), SECOND])).toEqual({ elected: names(['C']), soFar: false, vacancies: null });
    });

    it('says nothing from the names on the re-vote that follows it', () => {
      expect(summarize([hidden()], { currentRound: makeRoundOf(REVOTE_1) })).toEqual({
        elected: [],
        soFar: true,
        vacancies: null,
      });
    });

    it('says "so far" while a re-vote is under way, though the count is unknown', () => {
      for (const active of [
        { currentRound: makeRoundOf(REVOTE_2) },
        { pendingRound: makeRoundOf({ ...REVOTE_2, status: 'closed' }) },
      ]) {
        expect(summarize([FIRST, hidden(REVOTE_1)], active)).toEqual({
          elected: names(['A']),
          soFar: true,
          vacancies: null,
        });
      }
    });

    it('gives tellers the same summary, without what only they are told', () => {
      const undisclosedRevote = { roundId: 'round-1', candidateIds: ['E', 'F'], vacancyCount: 1 };
      expect(
        summarize([FIRST, hidden(REVOTE_1)], { isTeller: true, undisclosedRevote })
      ).toEqual({ elected: names(['A']), soFar: false, vacancies: null });
    });

    it('does not matter once a fresh round has started over', () => {
      expect(summarize([hidden(), FIRST, SECOND])).toEqual(AFTER_SECOND);
    });
  });

  it('never uses the tally tellers are still reviewing', () => {
    expect(
      summarize([FIRST, SECOND], {
        isTeller: true,
        pendingRound: makeRoundOf({ ...REVOTE_2, status: 'closed' }),
        pendingResult: {
          electionType: 'by_election',
          tallies: tallies(['E']),
          totalVotes: 1,
          selection: elects('E'),
          vacancyCount: 1,
        },
      })
    ).toEqual(AFTER_SECOND);
  });

  it('is absent in officer elections', () => {
    expect(getByElectionSummary(makeState({ roundLog: [SECOND, FIRST] }))).toBeNull();
  });
});
