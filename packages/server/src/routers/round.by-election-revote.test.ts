import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { seed, unauthedCaller, findKeyPaths, expectTRPCError, db, schema } from '../test/harness.js';
import type { Seeded } from '../test/harness.js';
import type { CloseVotingResult, RoundResult, WinnerSelection } from '@officer-election/shared';

// End-to-end through the tRPC routers: a re-vote among names tied for the
// last vacancy must fill only the vacancies still open, not the election's
// full vacancyCount, in the teller's review (closeVoting and every teller's
// pendingResult), the revealed result, and the round log.

type ByElectionClose = Extract<CloseVotingResult, { electionType: 'by_election' }>;
type ByElectionResult = Extract<RoundResult, { electionType: 'by_election' }>;

const NAMES = ['A', 'B', 'C', 'D', 'E'];

async function setup(vacancyCount: number, voters = 7) {
  return seed({
    electionType: 'by_election',
    vacancyCount,
    voters,
    candidates: NAMES.map((name) => ({ name })),
    startRound: false,
  });
}

function idOf(s: Seeded, name: string): string {
  return s.candidates.find((c) => c.name === name)!.id;
}

function names(tallies: { candidateName: string | null }[]): string[] {
  return tallies.map((t) => t.candidateName ?? 'Abstain').sort();
}

function elected(selection: WinnerSelection): string[] {
  if (selection.outcome === 'decisive') return names(selection.winners);
  if (selection.outcome === 'tie') return names(selection.decisiveWinners);
  return [];
}

// Three vacancies, three names per ballot: A 5 and B 5 elected, C and D tied at
// 2 for the third vacancy, E 1.
const TIE_FOR_THIRD = ['ABC', 'ABC', 'ABD', 'ABD', 'ABE'];

/**
 * Run one round start → votes → close, returning the teller's review. Each
 * ballot is a string of one-letter names ('ABC' names three people).
 */
async function runRound(
  s: Seeded,
  ballots: (string | null)[],
  start: { eligible?: string[]; vacancyCount?: number } = {}
): Promise<{ roundId: string; review: ByElectionClose }> {
  const teller = s.callerFor(s.teller);
  const round = await teller.round.start({
    office: start.eligible ? `Re-vote: ${start.eligible.join(', ')}` : 'Vote for vacancy',
    eligibleCandidateIds: start.eligible?.map((n) => idOf(s, n)),
    vacancyCount: start.vacancyCount,
  });
  for (const [i, ballot] of ballots.entries()) {
    await s.callerFor(s.voters[i]).round.vote(
      ballot === null
        ? { roundId: round.id, candidateId: null }
        : { roundId: round.id, candidateIds: [...ballot].map((n) => idOf(s, n)) }
    );
  }
  const review = await teller.round.closeVoting({ roundId: round.id });
  if (review.electionType !== 'by_election') throw new Error('expected by-election review');
  return { roundId: round.id, review };
}

async function reveal(s: Seeded, roundId: string): Promise<ByElectionResult> {
  await s.callerFor(s.teller).round.end({ roundId, disclosureLevel: 'all' });
  const state = await s.callerFor(s.voters[0]).election.get();
  // Read from the round log: `state.result` is the latest revealed round by
  // createdAt, which has one-second resolution, so rounds started in the same
  // second (as in these tests) are ambiguous there.
  const logged = state.roundLog.find((e) => e.round.id === roundId)?.result;
  if (!logged || logged.electionType !== 'by_election') throw new Error('expected round log entry');
  if (state.result?.round.id === roundId) expect(state.result).toEqual(logged);
  return logged;
}

describe('by-election re-vote for the last vacancy', () => {
  it('first round: unchanged, fills all the election’s vacancies', async () => {
    const s = await setup(3);
    const { roundId, review } = await runRound(s, TIE_FOR_THIRD);
    expect(review.vacancyCount).toBe(3);
    expect(review.selection).toMatchObject({ outcome: 'tie', seatsContested: 1 });
    expect(elected(review.selection)).toEqual(['A', 'B']);
    if (review.selection.outcome === 'tie') {
      expect(names(review.selection.tiedCandidates)).toEqual(['C', 'D']);
    }

    const result = await reveal(s, roundId);
    expect(result.vacancyCount).toBe(3);
    expect(result.selection).toEqual(review.selection);
  });

  it('elects only the name with more votes (3 vacancies, C 3 – D 2)', async () => {
    const s = await setup(3);
    const first = await runRound(s, TIE_FOR_THIRD);
    if (first.review.selection.outcome !== 'tie') throw new Error('expected tie');
    await reveal(s, first.roundId);

    const revote = await runRound(s, ['C', 'C', 'C', 'D', 'D'], {
      eligible: ['C', 'D'],
      vacancyCount: first.review.selection.seatsContested,
    });
    expect(revote.review.vacancyCount).toBe(1);
    expect(revote.review.selection.outcome).toBe('decisive');
    expect(elected(revote.review.selection)).toEqual(['C']);

    const result = await reveal(s, revote.roundId);
    expect(result.vacancyCount).toBe(1);
    expect(result.round.vacancyCount).toBe(1);
    expect(elected(result.selection)).toEqual(['C']);
  });

  it('every teller’s review of the re-vote elects only C; voters get no review', async () => {
    const s = await setup(3);
    // Promote the last voter (who casts no ballot below) to a second teller.
    await db
      .update(schema.participants)
      .set({ role: 'teller' })
      .where(eq(schema.participants.id, s.voters[6].id));
    const secondTeller = { ...s.voters[6], role: 'teller' as const };

    const first = await runRound(s, TIE_FOR_THIRD);
    await reveal(s, first.roundId);
    // election.get finds the pending round by createdAt, stored to the second;
    // backdate round 1 so the re-vote is unambiguously the most recent.
    await db
      .update(schema.rounds)
      .set({ createdAt: new Date(Date.now() - 60_000) })
      .where(eq(schema.rounds.id, first.roundId));
    const revote = await runRound(s, ['C', 'C', 'C', 'D', 'D'], { eligible: ['C', 'D'], vacancyCount: 1 });
    expect(elected(revote.review.selection)).toEqual(['C']);

    const tellerState = await s.callerFor(secondTeller).election.get();
    expect(tellerState.pendingRound?.id).toBe(revote.roundId);
    const pending = tellerState.pendingResult;
    if (!pending || pending.electionType !== 'by_election') throw new Error('expected pendingResult');
    expect(pending.vacancyCount).toBe(1);
    expect(pending.selection.outcome).toBe('decisive');
    expect(elected(pending.selection)).toEqual(['C']);
    expect(pending).toEqual(revote.review);

    const voterState = await s.callerFor(s.voters[5]).election.get();
    expect(voterState.pendingRound?.id).toBe(revote.roundId);
    expect(voterState.pendingResult).toBeUndefined();
  });

  it('a re-vote that ties again leads to another re-vote for the same vacancy', async () => {
    const s = await setup(3);
    const first = await runRound(s, TIE_FOR_THIRD);
    await reveal(s, first.roundId);

    const second = await runRound(s, ['C', 'C', 'D', 'D'], { eligible: ['C', 'D'], vacancyCount: 1 });
    expect(second.review.selection).toEqual({
      outcome: 'tie',
      decisiveWinners: [],
      tiedCandidates: expect.any(Array),
      seatsContested: 1,
    });
    await reveal(s, second.roundId);

    const third = await runRound(s, ['C', 'D', 'D'], { eligible: ['C', 'D'], vacancyCount: 1 });
    expect(elected(third.review.selection)).toEqual(['D']);
    expect(third.review.selection.outcome).toBe('decisive');
  });

  it('more than one vacancy left: elects one outright, re-votes the rest', async () => {
    const s = await setup(3);
    // A 3 elected; B, C, D tied at 2 for the other two vacancies.
    const first = await runRound(s, ['ABC', 'ACD', 'ABD']);
    expect(first.review.selection).toMatchObject({ outcome: 'tie', seatsContested: 2 });
    await reveal(s, first.roundId);

    // Re-vote for 2 vacancies among B, C, D: B 2, C 1, D 1 → B elected, C/D tied for 1.
    const second = await runRound(s, ['BC', 'BD'], {
      eligible: ['B', 'C', 'D'],
      vacancyCount: 2,
    });
    expect(second.review.vacancyCount).toBe(2);
    expect(second.review.selection).toMatchObject({ outcome: 'tie', seatsContested: 1 });
    expect(elected(second.review.selection)).toEqual(['B']);
    await reveal(s, second.roundId);

    // Clean 2-vacancy re-vote: both elected.
    const s2 = await setup(3);
    await reveal(s2, (await runRound(s2, ['ABC', 'ACD', 'ABD'])).roundId);
    const clean = await runRound(s2, ['BC', 'BC', 'BD'], {
      eligible: ['B', 'C', 'D'],
      vacancyCount: 2,
    });
    expect(clean.review.selection.outcome).toBe('decisive');
    expect(elected(clean.review.selection)).toEqual(['B', 'C']);
  });

  it('a name with zero votes in the re-vote is not elected', async () => {
    const s = await setup(3);
    await reveal(s, (await runRound(s, TIE_FOR_THIRD)).roundId);

    const revote = await runRound(s, ['C', 'C', 'C'], { eligible: ['C', 'D'], vacancyCount: 1 });
    expect(revote.review.selection.outcome).toBe('decisive');
    expect(elected(revote.review.selection)).toEqual(['C']);
  });

  it('abstentions in the re-vote do not change who is elected', async () => {
    const s = await setup(3);
    await reveal(s, (await runRound(s, TIE_FOR_THIRD)).roundId);

    const revote = await runRound(s, [null, null, null, 'C', 'C', 'D'], {
      eligible: ['C', 'D'],
      vacancyCount: 1,
    });
    expect(revote.review.totalVotes).toBe(6);
    expect(elected(revote.review.selection)).toEqual(['C']);
    const result = await reveal(s, revote.roundId);
    expect(elected(result.selection)).toEqual(['C']);
  });

  it('a cancelled re-vote does not affect the next one', async () => {
    const s = await setup(3);
    await reveal(s, (await runRound(s, TIE_FOR_THIRD)).roundId);

    const teller = s.callerFor(s.teller);
    const abandoned = await teller.round.start({
      office: 'Re-vote',
      eligibleCandidateIds: [idOf(s, 'C'), idOf(s, 'D')],
      vacancyCount: 1,
    });
    await teller.round.cancel({ roundId: abandoned.id });

    const revote = await runRound(s, ['C', 'C', 'C', 'D', 'D'], { eligible: ['C', 'D'], vacancyCount: 1 });
    expect(elected(revote.review.selection)).toEqual(['C']);
  });

  it('adds no participantId to the review or revealed state', async () => {
    const s = await setup(3);
    await reveal(s, (await runRound(s, TIE_FOR_THIRD)).roundId);
    const revote = await runRound(s, ['C', 'C', 'C', 'D', 'D'], { eligible: ['C', 'D'], vacancyCount: 1 });
    expect(findKeyPaths(revote.review, 'participantId')).toEqual([]);
    await s.callerFor(s.teller).round.end({ roundId: revote.roundId, disclosureLevel: 'all' });
    const state = await s.callerFor(s.voters[0]).election.get();
    expect(findKeyPaths(state, 'participantId')).toEqual([]);
  });

  it('rejects a re-vote without a vacancy count when the election has several', async () => {
    const s = await setup(3);
    const eligibleCandidateIds = [idOf(s, 'C'), idOf(s, 'D')];
    await expectTRPCError(
      s.callerFor(s.teller).round.start({ office: 'Re-vote', eligibleCandidateIds }),
      'BAD_REQUEST'
    );
    expect(await db.query.rounds.findMany({ where: eq(schema.rounds.electionId, s.election.id) })).toEqual([]);
  });

  it('a re-vote without a vacancy count fills the only vacancy of a one-vacancy election', async () => {
    const s = await setup(1);
    const revote = await runRound(s, ['C', 'C', 'C', 'D', 'D'], { eligible: ['C', 'D'] });
    expect(revote.review.vacancyCount).toBe(1);
    expect(elected(revote.review.selection)).toEqual(['C']);
  });

  it('rejects a vacancy count on an officer round', async () => {
    const s = await seed({ startRound: false });
    await expectTRPCError(
      s.callerFor(s.teller).round.start({ office: 'Chair', vacancyCount: 1 }),
      'BAD_REQUEST'
    );
  });
});

describe('election.create with several vacancies', () => {
  const input = { name: 'By-election', tellerName: 'Teller', electionType: 'by_election' as const };

  it('stores the number of vacancies', async () => {
    const { code } = await unauthedCaller().election.create({ ...input, vacancyCount: 3 });
    const election = await db.query.elections.findFirst({ where: eq(schema.elections.code, code) });
    expect(election?.vacancyCount).toBe(3);
  });

  it.each([0, 21, 1.5])('rejects %s vacancies', async (vacancyCount) => {
    await expectTRPCError(unauthedCaller().election.create({ ...input, vacancyCount }), 'BAD_REQUEST');
  });
});
