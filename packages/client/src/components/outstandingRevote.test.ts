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
import { getOutstandingRevote } from './outstandingRevote';

const CANDIDATES = ['ana', 'ben', 'cora'].map((id) => makeCandidate(id));
const tally = (id: string, count: number) => ({ candidateId: id, candidateName: id, count });

// Two vacancies: Ana elected, Ben and Cora tied for the other.
const TIE: WinnerSelection = {
  outcome: 'tie',
  decisiveWinners: [tally('ana', 2)],
  tiedCandidates: [tally('ben', 1), tally('cora', 1)],
  seatsContested: 1,
};
const REVOTE = { eligibleCandidateIds: ['ben', 'cora'], vacancyCount: 1 };

function revealed(
  id: string,
  selection: WinnerSelection,
  round: Partial<Round> = {},
  disclosureLevel: DisclosureLevel = 'top'
): RoundLogEntry {
  const r = makeRound({ id, electionType: 'by_election', status: 'revealed', disclosureLevel, ...round });
  return {
    round: r,
    // As the server does: no result in the log under `none`.
    result:
      disclosureLevel === 'none'
        ? null
        : { electionType: 'by_election', round: r, tallies: [], totalVotes: 4, selection, vacancyCount: r.vacancyCount ?? 2 },
  };
}

const cancelled = (id: string): RoundLogEntry => ({
  round: makeRound({ id, electionType: 'by_election', status: 'cancelled', ...REVOTE }),
  result: null,
});

function stateWith(
  roundLog: RoundLogEntry[],
  overrides: Partial<ElectionState> = {},
  candidates: Candidate[] = CANDIDATES
) {
  const state = makeByElectionState(candidates, { roundLog, ...overrides });
  if (state.election.electionType === 'by_election') state.election.vacancyCount = 2;
  return state;
}

const EXPECTED = {
  roundId: 'r1',
  names: [
    { id: 'ben', name: 'ben' },
    { id: 'cora', name: 'cora' },
  ],
  vacancyCount: 1,
};

describe('getOutstandingRevote', () => {
  it('after a tie: only those tied, for only the vacancies still open', () => {
    expect(getOutstandingRevote(stateWith([revealed('r1', TIE)]))).toEqual(EXPECTED);
  });

  it('is still outstanding after the re-vote is cancelled', () => {
    const log = [cancelled('r2'), revealed('r1', TIE)];
    expect(getOutstandingRevote(stateWith(log))).toEqual(EXPECTED);
  });

  it('is settled once a re-vote elects someone', () => {
    const settled = revealed('r2', { outcome: 'decisive', winners: [tally('ben', 3)] }, REVOTE);
    expect(getOutstandingRevote(stateWith([settled, revealed('r1', TIE)]))).toBeNull();
  });

  it('a re-vote in which nobody received a vote is still needed', () => {
    const empty = revealed('r2', { outcome: 'no_votes' }, REVOTE);
    expect(getOutstandingRevote(stateWith([empty, revealed('r1', TIE)]))).toEqual({
      ...EXPECTED,
      roundId: 'r2',
    });
    // A first round without votes is simply run again, not a re-vote.
    expect(getOutstandingRevote(stateWith([revealed('r1', { outcome: 'no_votes' })]))).toBeNull();
  });

  it('is not offered while a round is open or awaiting disclosure', () => {
    const log = [revealed('r1', TIE)];
    const round = makeRound({ id: 'r2', electionType: 'by_election' });
    expect(getOutstandingRevote(stateWith(log, { currentRound: round }))).toBeNull();
    expect(getOutstandingRevote(stateWith(log, { pendingRound: round }))).toBeNull();
  });

  it('leaves out names removed since, and uses current spellings', () => {
    const candidates = [
      makeCandidate('ana'),
      makeCandidate('ben', { name: 'Benjamin' }),
      makeCandidate('cora', { removedAt: 1 }),
    ];
    expect(getOutstandingRevote(stateWith([revealed('r1', TIE)], {}, candidates))?.names).toEqual([
      { id: 'ben', name: 'Benjamin' },
    ]);
  });

  it('undisclosed: uses what the server tells tellers about that round', () => {
    const log = [revealed('r1', TIE, {}, 'none')];
    const undisclosedRevote = { roundId: 'r1', candidateIds: ['ben', 'cora'], vacancyCount: 1 };
    expect(getOutstandingRevote(stateWith(log))).toBeNull();
    expect(getOutstandingRevote(stateWith(log, { undisclosedRevote }))).toEqual(EXPECTED);
    const older = { ...undisclosedRevote, roundId: 'r0' };
    expect(getOutstandingRevote(stateWith(log, { undisclosedRevote: older }))).toBeNull();
  });

  it('never applies to officer elections', () => {
    expect(getOutstandingRevote(makeState({ roundLog: [revealed('r1', TIE)] }))).toBeNull();
  });
});
