import type {
  Candidate,
  ElectionState,
  Participant,
  Round,
  RoundResult,
} from '@officer-election/shared';

// Small builders for client logic tests: each returns a valid object with
// unremarkable defaults, so a test only spells out the fields it is about.

const CREATED_AT = '2026-01-01T00:00:00.000Z';

export function makeParticipant(
  id: string,
  overrides: Partial<Omit<Participant, 'id'>> = {}
): Participant {
  return {
    id,
    name: id,
    role: 'voter',
    disqualifiedAt: null,
    joinedAt: CREATED_AT,
    ...overrides,
  };
}

export function makeCandidate(
  id: string,
  overrides: Partial<Omit<Candidate, 'id'>> = {}
): Candidate {
  return {
    id,
    electionId: 'election-1',
    name: id,
    displayOrder: 0,
    removedAt: null,
    createdAt: CREATED_AT,
    ...overrides,
  };
}

export function makeRound(overrides: Partial<Round> = {}): Round {
  return {
    id: 'round-1',
    office: 'Chair',
    description: null,
    electionType: 'officer',
    eligibleCandidateIds: null,
    vacancyCount: null,
    status: 'voting',
    disclosureLevel: null,
    closesAt: null,
    createdAt: CREATED_AT,
    ...overrides,
  };
}

export function makeOfficerResult(round: Round): RoundResult {
  return {
    electionType: 'officer',
    round,
    tallies: [{ candidateId: 'alice', candidateName: 'Alice', count: 2 }],
    totalVotes: 2,
    hasMajority: true,
    majorityThreshold: 2,
  };
}

const ELECTION_BASE = {
  id: 'election-1',
  code: 'ABC123',
  name: 'Test Election',
  bodySize: null,
  allowAbstain: true,
  createdAt: CREATED_AT,
  expiresAt: '2026-02-01T00:00:00.000Z',
};

/** An officer election with no round open, seen by the voter `me`. */
export function makeState(overrides: Partial<ElectionState> = {}): ElectionState {
  return {
    election: { ...ELECTION_BASE, electionType: 'officer', vacancyCount: null },
    participants: [makeParticipant('me')],
    currentParticipantId: 'me',
    isTeller: false,
    currentRound: null,
    pendingRound: null,
    votedCount: 0,
    totalParticipants: 1,
    hasVoted: false,
    roundLog: [],
    serverNow: 0,
    ...overrides,
  };
}

/** A by-election whose list of eligible members is `candidates`. */
export function makeByElectionState(
  candidates: Candidate[],
  overrides: Partial<ElectionState> = {}
): ElectionState {
  return makeState({
    election: { ...ELECTION_BASE, electionType: 'by_election', vacancyCount: 1, candidates },
    ...overrides,
  });
}
