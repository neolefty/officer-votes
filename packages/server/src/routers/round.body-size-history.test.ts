import type { Request } from 'express';
import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { seed, db, schema, appRouter } from '../test/harness.js';
import type { Seeded, TestParticipant } from '../test/harness.js';

// Pins the decision in BODY_SIZE_HISTORY_DESIGN.md (repo root): the body size
// is a fixed fact about the institution, so the only reason to edit it is that
// it was entered wrong. Majority is therefore always counted against the
// election's *current* bodySize, and a correction recounts every round,
// including rounds already revealed. Do not "fix" this by snapshotting the
// base on the round.

// The harness binds ctx.election at seed time; production reloads it per
// request (trpc context), so re-read the row after setBodySize.
async function freshCaller(s: Seeded, participant: TestParticipant) {
  const election = (await db.query.elections.findFirst({
    where: eq(schema.elections.id, s.election.id),
  }))!;
  return appRouter.createCaller({ req: {} as Request, participant, election });
}

async function voteAllFor(s: Seeded, candidateId: string) {
  for (const v of s.voters) {
    await s.callerFor(v).round.vote({ roundId: s.round!.id, candidateId });
  }
}

async function officerLogResult(s: Seeded, participant: TestParticipant) {
  const state = await (await freshCaller(s, participant)).election.get();
  const logged = state.roundLog.find((e) => e.round.id === s.round!.id)!.result!;
  if (logged.electionType !== 'officer') throw new Error('expected officer');
  if (state.result?.electionType !== 'officer') throw new Error('expected officer');
  return { logged, latest: state.result };
}

describe('body size changes recount past rounds', () => {
  it('a revealed "elected, without counts" round is recounted when the body size is corrected', async () => {
    // 3 of a 5-member body is a majority (threshold 3).
    const s = await seed({ voters: 3, bodySize: 5 });
    const teller = s.callerFor(s.teller);
    await voteAllFor(s, s.teller.id);

    const review = await teller.round.closeVoting({ roundId: s.round!.id });
    if (review.electionType !== 'officer') throw new Error('expected officer');
    expect(review.hasMajority).toBe(true);
    await teller.round.end({ roundId: s.round!.id, disclosureLevel: 'top_no_count' });

    // The body is really 9: 3 of 9 is not a majority, in the log and on Latest.
    await teller.election.setBodySize({ bodySize: 9 });
    const corrected = await officerLogResult(s, s.voters[0]);
    for (const result of [corrected.logged, corrected.latest]) {
      expect(result.hasMajority).toBe(false);
      expect(result.majorityThreshold).toBe(5);
    }

    // A mistaken edit is undone by setting the value back.
    await teller.election.setBodySize({ bodySize: 5 });
    const restored = await officerLogResult(s, s.voters[0]);
    for (const result of [restored.logged, restored.latest]) {
      expect(result.hasMajority).toBe(true);
      expect(result.majorityThreshold).toBe(3);
    }
  });

  it('clearing the body size recounts a past round against votes cast', async () => {
    // 3 of a 9-member body: no majority. Revealed with counts.
    const s = await seed({ voters: 3, bodySize: 9 });
    const teller = s.callerFor(s.teller);
    await voteAllFor(s, s.teller.id);
    await teller.round.closeVoting({ roundId: s.round!.id });
    await teller.round.end({ roundId: s.round!.id, disclosureLevel: 'top' });

    const before = await officerLogResult(s, s.voters[0]);
    expect(before.logged.hasMajority).toBe(false);
    expect(before.logged.majorityThreshold).toBe(5);

    // Cleared: the base is votes cast, and 3 of 3 is a majority.
    await teller.election.setBodySize({ bodySize: null });
    const after = await officerLogResult(s, s.voters[0]);
    expect(after.logged.hasMajority).toBe(true);
    expect(after.logged.majorityThreshold).toBe(2);
  });

  it('the review and the top_no_count check use the body size as corrected during review', async () => {
    // No body size: 3 of 3 votes cast is a majority at close.
    const s = await seed({ voters: 3 });
    const teller = s.callerFor(s.teller);
    await voteAllFor(s, s.teller.id);
    const review = await teller.round.closeVoting({ roundId: s.round!.id });
    if (review.electionType !== 'officer') throw new Error('expected officer');
    expect(review.hasMajority).toBe(true);

    // A second teller sets the body size to 9 while the round is under review.
    // The review every teller refetches is recounted, and the reveal agrees with
    // it: "elected, without counts" is refused and other levels work.
    await teller.election.setBodySize({ bodySize: 9 });
    const tellerNow = await freshCaller(s, s.teller);
    const { pendingResult } = await tellerNow.election.get();
    expect(pendingResult).toMatchObject({ hasMajority: false, majorityThreshold: 5, bodySize: 9 });
    await expect(
      tellerNow.round.end({ roundId: s.round!.id, disclosureLevel: 'top_no_count' })
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      tellerNow.round.end({ roundId: s.round!.id, disclosureLevel: 'top' })
    ).resolves.toEqual({ success: true });
  });
});

describe('abstentions and the top_no_count check', () => {
  it('a majority of abstentions does not allow "elected, without counts"', async () => {
    // 3 abstain, 2 vote for a name: nobody has a majority of the 5 votes cast.
    const s = await seed({ voters: 5 });
    const teller = s.callerFor(s.teller);
    for (const [i, v] of s.voters.entries()) {
      await s.callerFor(v).round.vote({
        roundId: s.round!.id,
        candidateId: i < 3 ? null : s.teller.id,
      });
    }

    const review = await teller.round.closeVoting({ roundId: s.round!.id });
    if (review.electionType !== 'officer') throw new Error('expected officer');
    expect(review.hasMajority).toBe(false);

    // The reveal check agrees with the review.
    await expect(
      teller.round.end({ roundId: s.round!.id, disclosureLevel: 'top_no_count' })
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});

describe('a tie when more votes are cast than the body size', () => {
  it('is not a majority in the review, at reveal or in the result', async () => {
    // 2-2 with a body size of 3: each name passes half of 3, but neither is elected.
    const s = await seed({ voters: 4, bodySize: 3 });
    const teller = s.callerFor(s.teller);
    for (const [i, v] of s.voters.entries()) {
      await s.callerFor(v).round.vote({ roundId: s.round!.id, candidateId: s.voters[i % 2].id });
    }

    const review = await teller.round.closeVoting({ roundId: s.round!.id });
    expect(review).toMatchObject({ electionType: 'officer', hasMajority: false });
    await expect(
      teller.round.end({ roundId: s.round!.id, disclosureLevel: 'top_no_count' })
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    await teller.round.end({ roundId: s.round!.id, disclosureLevel: 'top' });
    const { logged, latest } = await officerLogResult(s, s.voters[0]);
    expect(logged.hasMajority).toBe(false);
    expect(latest.hasMajority).toBe(false);
  });
});
