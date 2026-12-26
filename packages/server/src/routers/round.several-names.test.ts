import { describe, it, expect, vi, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import {
  db,
  schema,
  seed,
  unauthedCaller,
  votesForRound,
  voteRecordsForRound,
  expectTRPCError,
  findKeyPaths,
} from '../test/harness.js';
import type { SeedOptions, Seeded } from '../test/harness.js';
import { sseManager } from '../sse.js';

// Ballots that hold several names: one for each vacancy the round fills.

afterEach(() => {
  vi.restoreAllMocks();
});

async function setup(opts: SeedOptions = {}) {
  const s = await seed({
    electionType: 'by_election',
    vacancyCount: 2,
    candidates: ['A', 'B', 'C', 'D'].map((name) => ({ name })),
    ...opts,
  });
  const ids = (names: string) =>
    [...names].map((n) => s.candidates.find((c) => c.name === n)!.id);
  return { s, ids, roundId: s.round!.id };
}

async function expectNothingRecorded(s: Seeded) {
  expect(await votesForRound(s.round!.id)).toEqual([]);
  expect(await voteRecordsForRound(s.round!.id)).toEqual([]);
}

/** The ids on a stored ballot. */
function idsOn(vote: typeof schema.votes.$inferSelect) {
  return [vote.candidateId, ...(vote.additionalCandidateIds ?? [])];
}

describe('round.vote with several names', () => {
  it('counts one vote for each name and one ballot for each voter', async () => {
    const { s, ids, roundId } = await setup();
    await s.callerFor(s.voters[0]).round.vote({ roundId, candidateIds: ids('AB') });
    await s.callerFor(s.voters[1]).round.vote({ roundId, candidateIds: ids('CB') });
    await s.callerFor(s.voters[2]).round.vote({ roundId, candidateId: null });

    const open = await s.callerFor(s.voters[0]).election.get();
    expect(open.votedCount).toBe(3);

    const review = await s.callerFor(s.teller).round.closeVoting({ roundId });
    expect(review.totalVotes).toBe(3);
    expect(review.tallies.map((t) => [t.candidateName, t.count])).toEqual([
      ['B', 2],
      ['A', 1],
      ['C', 1],
      [null, 1],
    ]);
    if (review.electionType !== 'by_election') throw new Error('expected by-election');
    expect(review.selection).toMatchObject({ outcome: 'tie', seatsContested: 1 });
  });

  it('counts the names of one ballot when a voter sends several at once', async () => {
    const { s, ids, roundId } = await setup();
    const caller = s.callerFor(s.voters[0]);

    const outcomes = await Promise.allSettled(
      ['AB', 'CD', 'AC'].map((names) =>
        caller.round.vote({ roundId, candidateIds: ids(names) })
      )
    );

    expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
    for (const o of outcomes) {
      if (o.status === 'rejected') {
        expect(o.reason.message).toBe('You have already voted in this round');
      }
    }
    const accepted = ['AB', 'CD', 'AC'][outcomes.findIndex((o) => o.status === 'fulfilled')];
    const votes = await votesForRound(roundId);
    expect(votes).toHaveLength(1);
    expect(idsOn(votes[0]).sort()).toEqual(ids(accepted).sort());
    expect(await voteRecordsForRound(roundId)).toHaveLength(1);

    const review = await s.callerFor(s.teller).round.closeVoting({ roundId });
    expect(review.totalVotes).toBe(1);
    expect(review.tallies.map((t) => [t.candidateName, t.count])).toEqual(
      [...accepted].map((name) => [name, 1])
    );
  });

  it.each([
    ['too few names', 'A'],
    ['too many names', 'ABC'],
    ['a repeated name', 'AA'],
    ['a repeated name beyond the count', 'ABB'],
  ])('rejects %s', async (_label, names) => {
    const { s, ids, roundId } = await setup();
    await expectTRPCError(
      s.callerFor(s.voters[0]).round.vote({ roundId, candidateIds: ids(names) }),
      'BAD_REQUEST'
    );
    await expectNothingRecorded(s);
  });

  it('rejects the single-name form (an outdated page) and an empty list', async () => {
    const { s, ids, roundId } = await setup();
    const voter = s.callerFor(s.voters[0]);
    await expectTRPCError(voter.round.vote({ roundId, candidateId: ids('A')[0] }), 'BAD_REQUEST');
    await expectTRPCError(voter.round.vote({ roundId, candidateIds: [] }), 'BAD_REQUEST');
    await expectNothingRecorded(s);
  });

  it('rejects the whole ballot when any one name is not valid', async () => {
    const { s, ids, roundId } = await setup({
      candidates: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D', removed: true }],
      eligibleCandidateNames: ['A', 'B'],
      roundVacancyCount: 2,
    });
    const voter = s.callerFor(s.voters[0]);
    for (const candidateIds of [ids('AC'), ids('AD'), [ids('A')[0], 'no-such-id']]) {
      await expectTRPCError(voter.round.vote({ roundId, candidateIds }), 'BAD_REQUEST');
    }
    await expectNothingRecorded(s);
  });

  it('asks a re-vote ballot for only as many names as it fills', async () => {
    const { s, ids, roundId } = await setup({
      vacancyCount: 3,
      eligibleCandidateNames: ['B', 'C', 'D'],
      roundVacancyCount: 2,
    });
    const voter = s.callerFor(s.voters[0]);
    await expectTRPCError(voter.round.vote({ roundId, candidateIds: ids('BCD') }), 'BAD_REQUEST');
    await voter.round.vote({ roundId, candidateIds: ids('BC') });
    expect(await votesForRound(roundId)).toHaveLength(1);
  });

  it('asks for every listed name when there are fewer than the vacancies', async () => {
    const { s, ids, roundId } = await setup({
      vacancyCount: 3,
      candidates: [{ name: 'A' }, { name: 'B' }, { name: 'C', removed: true }],
    });
    await s.callerFor(s.voters[0]).round.vote({ roundId, candidateIds: ids('AB') });
    expect(await votesForRound(roundId)).toHaveLength(1);
  });

  it('rejects several names on an officer ballot', async () => {
    const s = await seed();
    await expectTRPCError(
      s.callerFor(s.voters[0]).round.vote({
        roundId: s.round!.id,
        candidateIds: [s.voters[1].id, s.voters[2].id],
      }),
      'BAD_REQUEST'
    );
    await expectNothingRecorded(s);
  });

  it('rejects an unauthenticated ballot and a closed round', async () => {
    const { s, ids, roundId } = await setup();
    const ballot = { roundId, candidateIds: ids('AB') };
    await expectTRPCError(unauthedCaller().round.vote(ballot), 'UNAUTHORIZED');
    await s.callerFor(s.teller).round.closeVoting({ roundId });
    await expectTRPCError(s.callerFor(s.voters[0]).round.vote(ballot), 'NOT_FOUND');
    await expectNothingRecorded(s);
  });
});

describe('changing a ballot with several names', () => {
  it('replaces every name, abstains, and names people again', async () => {
    const { s, ids, roundId } = await setup();
    const voter = s.callerFor(s.voters[0]);
    await voter.round.vote({ roundId, candidateIds: ids('AB') });

    await voter.round.changeVote({ roundId, candidateIds: ids('CD') });
    let votes = await votesForRound(roundId);
    expect(votes).toHaveLength(1);
    expect(idsOn(votes[0]).sort()).toEqual(ids('CD').sort());

    await voter.round.changeVote({ roundId, candidateId: null });
    votes = await votesForRound(roundId);
    expect(votes).toHaveLength(1);
    expect(idsOn(votes[0])).toEqual([null]);

    await voter.round.changeVote({ roundId, candidateIds: ids('AD') });
    votes = await votesForRound(roundId);
    expect(idsOn(votes[0]).sort()).toEqual(ids('AD').sort());
  });

  it('keeps the original ballot when the new one is not valid', async () => {
    const { s, ids, roundId } = await setup();
    const voter = s.callerFor(s.voters[0]);
    await voter.round.vote({ roundId, candidateIds: ids('AB') });
    await expectTRPCError(voter.round.changeVote({ roundId, candidateIds: ids('C') }), 'BAD_REQUEST');
    const [vote] = await votesForRound(roundId);
    expect(idsOn(vote).sort()).toEqual(ids('AB').sort());
  });

  it('withdrawing removes the whole ballot', async () => {
    const { s, ids, roundId } = await setup();
    const voter = s.callerFor(s.voters[0]);
    await voter.round.vote({ roundId, candidateIds: ids('AB') });
    await voter.round.retractVote({ roundId });
    await expectNothingRecorded(s);
  });
});

describe('anonymity of ballots with several names', () => {
  it('severs the voter link at close, and never sends which names shared a ballot', async () => {
    const broadcast = vi.spyOn(sseManager, 'broadcast');
    const { s, ids, roundId } = await setup();
    for (const voter of s.voters) {
      await s.callerFor(voter).round.vote({ roundId, candidateIds: ids('AB') });
    }
    const teller = s.callerFor(s.teller);
    const openState = await teller.election.get();
    const review = await teller.round.closeVoting({ roundId });

    const votes = await votesForRound(roundId);
    expect(votes).toHaveLength(s.voters.length);
    expect(votes.every((v) => v.participantId === null)).toBe(true);

    await teller.round.end({ roundId, disclosureLevel: 'all' });
    const revealed = await teller.election.get();
    const payloads = [openState, review, revealed, broadcast.mock.calls.map((c) => c[2])];
    expect(findKeyPaths(payloads, 'additionalCandidateIds')).toEqual([]);
    expect(findKeyPaths(payloads, 'candidateIds')).toEqual([]);
    expect(
      findKeyPaths(payloads, 'participantId').filter((p) => !p.includes('.voterStatus['))
    ).toEqual([]);
  });

  it('does not store the order the names were chosen in', async () => {
    const { s, ids, roundId } = await setup();
    await s.callerFor(s.voters[0]).round.vote({ roundId, candidateIds: ids('AB') });
    await s.callerFor(s.voters[1]).round.vote({ roundId, candidateIds: ids('BA') });
    const [first, second] = await votesForRound(roundId);
    expect(idsOn(first)).toEqual(idsOn(second));
  });
});

describe('candidate.remove', () => {
  it('keeps the name for results wherever it sits on a ballot', async () => {
    const { s, ids, roundId } = await setup();
    await s.callerFor(s.voters[0]).round.vote({ roundId, candidateIds: ids('AB') });
    for (const id of ids('AB')) {
      await s.callerFor(s.teller).candidate.remove({ id });
      const row = await db.query.candidates.findFirst({ where: eq(schema.candidates.id, id) });
      expect(row?.removedAt).toEqual(expect.any(Number));
    }
    const review = await s.callerFor(s.teller).round.closeVoting({ roundId });
    expect(review.tallies.map((t) => t.candidateName)).toEqual(['A', 'B']);
  });
});
