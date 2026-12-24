import { describe, it, expect, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { seed, expectTRPCError, db, schema } from '../test/harness.js';
import type { Seeded } from '../test/harness.js';
import { sseManager } from '../sse.js';

function countFor(result: { tallies: { candidateId: string | null; count: number }[] }, candidateId: string | null) {
  return result.tallies.find((t) => t.candidateId === candidateId)?.count ?? 0;
}

describe('round.closeVoting', () => {
  async function castVotes(s: Seeded, choices: (string | null)[]) {
    for (const [i, candidateId] of choices.entries()) {
      await s.callerFor(s.voters[i]).round.vote({ roundId: s.round!.id, candidateId });
    }
  }

  it('tallies reflect a changed vote', async () => {
    const s = await seed({ voters: 3 });
    const a = s.teller.id;
    const b = s.voters[0].id;
    await castVotes(s, [a, a, b]);

    // Voter 2 changes A → B; the final tally must count B, not A.
    await s.callerFor(s.voters[1]).round.changeVote({ roundId: s.round!.id, candidateId: b });
    const result = await s.callerFor(s.teller).round.closeVoting({ roundId: s.round!.id });

    expect(result.totalVotes).toBe(3);
    expect(countFor(result, b)).toBe(2);
    expect(countFor(result, a)).toBe(1);
  });

  it('tallies drop a withdrawn vote', async () => {
    const s = await seed({ voters: 3 });
    const a = s.teller.id;
    await castVotes(s, [a, a, a]);

    await s.callerFor(s.voters[2]).round.retractVote({ roundId: s.round!.id });
    const result = await s.callerFor(s.teller).round.closeVoting({ roundId: s.round!.id });

    expect(result.totalVotes).toBe(2);
    expect(countFor(result, a)).toBe(2);
  });

  it('computes officer majority against bodySize', async () => {
    const s = await seed({ voters: 3, bodySize: 9 });
    const a = s.teller.id;
    await castVotes(s, [a, a, a]);

    const result = await s.callerFor(s.teller).round.closeVoting({ roundId: s.round!.id });
    if (result.electionType !== 'officer') throw new Error('expected officer result');

    // 3 of a 9-member body is not a majority (threshold 5)
    expect(result.majorityThreshold).toBe(5);
    expect(result.hasMajority).toBe(false);
  });

  it('rejects closing a round that is not voting', async () => {
    const s = await seed();
    const teller = s.callerFor(s.teller);
    await teller.round.closeVoting({ roundId: s.round!.id });

    await expectTRPCError(teller.round.closeVoting({ roundId: s.round!.id }), 'NOT_FOUND');
  });

  it('is teller-only', async () => {
    const s = await seed();
    await expectTRPCError(
      s.callerFor(s.voters[0]).round.closeVoting({ roundId: s.round!.id }),
      'FORBIDDEN'
    );
  });

  it('change and retract lose the race to close', async () => {
    const s = await seed();
    const caller = s.callerFor(s.voters[0]);
    await caller.round.vote({ roundId: s.round!.id, candidateId: s.teller.id });
    await s.callerFor(s.teller).round.closeVoting({ roundId: s.round!.id });

    // Status flips first, so mutations requiring `voting` are rejected.
    await expectTRPCError(
      caller.round.changeVote({ roundId: s.round!.id, candidateId: null }),
      'NOT_FOUND'
    );
    await expectTRPCError(caller.round.retractVote({ roundId: s.round!.id }), 'NOT_FOUND');
  });
});

describe('shared teller review of a closed round', () => {
  async function seedClosed() {
    const s = await seed({ voters: 3 });
    // Promote a voter so the election has a second teller.
    await db
      .update(schema.participants)
      .set({ role: 'teller' })
      .where(eq(schema.participants.id, s.voters[0].id));
    const secondTeller = { ...s.voters[0], role: 'teller' as const };
    await s.callerFor(s.voters[1]).round.vote({ roundId: s.round!.id, candidateId: s.teller.id });
    await s.callerFor(s.voters[2]).round.vote({ roundId: s.round!.id, candidateId: s.teller.id });
    const closeResult = await s.callerFor(s.teller).round.closeVoting({ roundId: s.round!.id });
    return { s, secondTeller, closeResult };
  }

  it('gives every teller the same tally the closing teller got', async () => {
    const { s, secondTeller, closeResult } = await seedClosed();

    const state = await s.callerFor(secondTeller).election.get();
    expect(state.pendingRound?.id).toBe(s.round!.id);
    expect(state.pendingResult).toEqual(closeResult);
  });

  it('never sends the undisclosed tally to voters', async () => {
    const { s } = await seedClosed();

    const state = await s.callerFor(s.voters[1]).election.get();
    expect(state.pendingRound?.id).toBe(s.round!.id);
    expect(state.pendingResult).toBeUndefined();
    expect(state.result).toBeUndefined();
  });

  it('lets any teller share, and the first disclosure level stands', async () => {
    const { s, secondTeller } = await seedClosed();

    await s.callerFor(secondTeller).round.end({ roundId: s.round!.id, disclosureLevel: 'top' });
    // A second teller pressing Share afterwards is a no-op, not an error.
    await expect(
      s.callerFor(s.teller).round.end({ roundId: s.round!.id, disclosureLevel: 'all' })
    ).resolves.toEqual({ success: true });

    const state = await s.callerFor(s.teller).election.get();
    expect(state.pendingRound).toBeNull();
    expect(state.pendingResult).toBeUndefined();
    expect(state.result?.round.disclosureLevel).toBe('top');
  });

  describe('the highlighted disclosure option', () => {
    it('starts unset and follows the last teller to pick', async () => {
      const { s, secondTeller } = await seedClosed();
      const roundId = s.round!.id;
      expect((await s.callerFor(s.teller).election.get()).pendingDisclosure).toBeNull();

      await s.callerFor(s.teller).round.selectDisclosure({ roundId, disclosureLevel: 'all' });
      expect((await s.callerFor(secondTeller).election.get()).pendingDisclosure).toBe('all');

      await s.callerFor(secondTeller).round.selectDisclosure({ roundId, disclosureLevel: 'none' });
      expect((await s.callerFor(s.teller).election.get()).pendingDisclosure).toBe('none');
    });

    it('shares nothing: the round stays closed and voters learn no level', async () => {
      const { s } = await seedClosed();
      const roundId = s.round!.id;
      const broadcast = vi.spyOn(sseManager, 'broadcast');

      await s.callerFor(s.teller).round.selectDisclosure({ roundId, disclosureLevel: 'all' });

      // The broadcast reaches voters, so it names the round and nothing else.
      const calls = broadcast.mock.calls.filter(([, event]) => event === 'disclosure_selected');
      expect(calls.map(([, , data]) => data)).toEqual([{ roundId }]);
      broadcast.mockRestore();

      const state = await s.callerFor(s.voters[1]).election.get();
      expect(state.pendingRound?.status).toBe('closed');
      expect(state.pendingRound?.disclosureLevel).toBeNull();
      expect(state.pendingDisclosure).toBeUndefined();
      expect(state.pendingResult).toBeUndefined();
      expect(JSON.stringify(state)).not.toContain('pendingDisclosure');
    });

    it('does not decide what is shared: the level passed to Share stands', async () => {
      const { s } = await seedClosed();
      const roundId = s.round!.id;
      const teller = s.callerFor(s.teller);
      await teller.round.selectDisclosure({ roundId, disclosureLevel: 'all' });
      await teller.round.end({ roundId, disclosureLevel: 'none' });

      const state = await teller.election.get();
      expect(state.result?.round.disclosureLevel).toBe('none');
      expect(state.pendingDisclosure).toBeUndefined();
    });

    it('is teller-only', async () => {
      const { s } = await seedClosed();
      await expectTRPCError(
        s.callerFor(s.voters[1]).round.selectDisclosure({
          roundId: s.round!.id,
          disclosureLevel: 'all',
        }),
        'FORBIDDEN'
      );
    });

    it('is refused unless the round is closed and awaiting sharing', async () => {
      const open = await seed();
      await expectTRPCError(
        open.callerFor(open.teller).round.selectDisclosure({
          roundId: open.round!.id,
          disclosureLevel: 'all',
        }),
        'NOT_FOUND'
      );

      const { s } = await seedClosed();
      const teller = s.callerFor(s.teller);
      await teller.round.end({ roundId: s.round!.id, disclosureLevel: 'top' });
      await expectTRPCError(
        teller.round.selectDisclosure({ roundId: s.round!.id, disclosureLevel: 'all' }),
        'NOT_FOUND'
      );
    });
  });

  // seedClosed gives one name 2 of 2 votes: a majority until the body size is 9.
  describe('the highlighted option when the body size changes', () => {
    async function setBodySize(s: Seeded, bodySize: number | null) {
      await s.callerFor(s.teller).election.setBodySize({ bodySize });
      const [election] = await db
        .select()
        .from(schema.elections)
        .where(eq(schema.elections.id, s.election.id));
      // Callers read this object, as a real request reads the row afresh.
      Object.assign(s.election, election);
    }
    const pendingFor = async (s: Seeded, who: Seeded['teller']) =>
      (await s.callerFor(who).election.get()).pendingDisclosure;

    it('keeps the default as the pick when the majority is lost, for every teller', async () => {
      const { s, secondTeller } = await seedClosed();
      await setBodySize(s, 9);

      expect(await pendingFor(s, s.teller)).toBe('top_no_count');
      expect(await pendingFor(s, secondTeller)).toBe('top_no_count');
      expect(await pendingFor(s, s.voters[1])).toBeUndefined();
    });

    it('stays unset while the majority stands', async () => {
      const { s } = await seedClosed();
      await setBodySize(s, 3);
      expect(await pendingFor(s, s.teller)).toBeNull();
    });

    it('stays unset when there was no majority to lose', async () => {
      const s = await seed({ voters: 3, bodySize: 9 });
      await s.callerFor(s.voters[0]).round.vote({ roundId: s.round!.id, candidateId: s.teller.id });
      await s.callerFor(s.teller).round.closeVoting({ roundId: s.round!.id });
      await setBodySize(s, 7);
      expect(await pendingFor(s, s.teller)).toBeNull();
    });

    it("leaves a teller's own pick alone", async () => {
      const { s } = await seedClosed();
      await s
        .callerFor(s.teller)
        .round.selectDisclosure({ roundId: s.round!.id, disclosureLevel: 'none' });
      await setBodySize(s, 9);
      expect(await pendingFor(s, s.teller)).toBe('none');
    });
  });

  it('still rejects sharing a round that was cancelled', async () => {
    const { s, secondTeller } = await seedClosed();
    await s.callerFor(secondTeller).round.cancel({ roundId: s.round!.id });

    await expectTRPCError(
      s.callerFor(s.teller).round.end({ roundId: s.round!.id, disclosureLevel: 'top' }),
      'NOT_FOUND'
    );
  });
});
