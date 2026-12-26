import { describe, it, expect, vi, afterEach } from 'vitest';
import type { DisclosureLevel, ElectionState, RoundResult } from '@officer-election/shared';
import { seed, expectTRPCError, findKeyPaths } from './test/harness.js';
import type { Seeded } from './test/harness.js';
import { sseManager } from './sse.js';

// Revealed results must carry no more than the round's disclosure level
// permits — not just in what the client renders, but in what goes over the
// wire. Every participant (teller included) gets the same redacted result
// once a level is chosen; the teller's private review is the closeVoting
// response, before disclosure.

afterEach(() => {
  vi.restoreAllMocks();
});

const LEVELS: DisclosureLevel[] = ['none', 'top', 'top_no_count', 'all'];

interface Scenario {
  s: Seeded;
  /** Ids of names that should be visible under `top` / `top_no_count`. */
  topIds: string[];
  /** Ids of names that must never appear outside `all`. */
  hiddenIds: string[];
  /** Full tally expected under `all`, abstain keyed as null. */
  fullTally: Map<string | null, number>;
}

/** One choice per voter: a name, several names, or null to abstain. */
async function cast(s: Seeded, choices: (string | string[] | null)[]) {
  const roundId = s.round!.id;
  for (const [i, choice] of choices.entries()) {
    await s
      .callerFor(s.voters[i])
      .round.vote(
        Array.isArray(choice) ? { roundId, candidateIds: choice } : { roundId, candidateId: choice }
      );
  }
}

// Officer: A gets a majority (4 of 6), B one vote, one abstention.
async function officerScenario(): Promise<Scenario> {
  const s = await seed({ voters: 6 });
  const a = s.teller.id;
  const b = s.voters[0].id;
  await cast(s, [a, a, a, a, b, null]);
  return {
    s,
    topIds: [a],
    hiddenIds: [b],
    fullTally: new Map([[a, 4], [b, 1], [null, 1]]),
  };
}

// By-election, 2 vacancies, so 2 names per ballot: X 6, Y 4 elected; Z 1, W 1
// not; one abstention.
async function byElectionScenario(): Promise<Scenario> {
  const s = await seed({
    voters: 7,
    electionType: 'by_election',
    vacancyCount: 2,
    candidates: [{ name: 'X' }, { name: 'Y' }, { name: 'Z' }, { name: 'W' }],
  });
  const [x, y, z, w] = s.candidates.map((c) => c.id);
  await cast(s, [[x, y], [x, y], [y, x], [y, x], [x, z], [x, w], null]);
  return {
    s,
    topIds: [x, y],
    hiddenIds: [z, w],
    fullTally: new Map([[x, 6], [y, 4], [z, 1], [w, 1], [null, 1]]),
  };
}

// By-election re-vote: 3 vacancies, this round fills the 1 still open among
// X, Y, Z. X 3 elected; Y 2 and Z 1 not (counted against the election's 3
// vacancies, all three would be surfaced); one abstention.
async function byElectionReVoteScenario(): Promise<Scenario> {
  const s = await seed({
    voters: 7,
    electionType: 'by_election',
    vacancyCount: 3,
    candidates: [{ name: 'X' }, { name: 'Y' }, { name: 'Z' }, { name: 'W' }],
    eligibleCandidateNames: ['X', 'Y', 'Z'],
    roundVacancyCount: 1,
  });
  const [x, y, z] = s.candidates.map((c) => c.id);
  await cast(s, [x, x, x, y, y, z, null]);
  return {
    s,
    topIds: [x],
    hiddenIds: [y, z],
    fullTally: new Map([[x, 3], [y, 2], [z, 1], [null, 1]]),
  };
}

/** Close and reveal at `level`, returning the round_ended broadcast result. */
async function reveal(sc: Scenario, level: DisclosureLevel) {
  const teller = sc.s.callerFor(sc.s.teller);
  await teller.round.closeVoting({ roundId: sc.s.round!.id });
  const broadcast = vi.spyOn(sseManager, 'broadcast');
  await teller.round.end({ roundId: sc.s.round!.id, disclosureLevel: level });
  const ended = broadcast.mock.calls.filter(([, event]) => event === 'round_ended');
  expect(ended).toHaveLength(1);
  return (ended[0][2] as { result?: RoundResult }).result;
}

/** Every value stored under `key`, at any depth. */
function collectValues(value: unknown, key: string): unknown[] {
  if (Array.isArray(value)) return value.flatMap((v) => collectValues(v, key));
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => [
      ...(k === key ? [v] : []),
      ...collectValues(v, key),
    ]);
  }
  return [];
}

function talliesById(result: RoundResult) {
  return new Map(result.tallies.map((t) => [t.candidateId, t.count]));
}

function expectRedacted(sc: Scenario, level: DisclosureLevel, result: RoundResult) {
  // Never under any level: anything tying a ballot to a voter.
  expect(findKeyPaths(result, 'participantId')).toEqual([]);
  expect(result.totalVotes).toBe(sc.s.voters.length);

  // The round's own metadata is excluded: a re-vote's eligibleCandidateIds
  // lists every name on that ballot, which voters already see.
  const ids = JSON.stringify({ ...result, round: null });
  if (level === 'all') {
    // Positive control: the full tally is disclosed.
    expect(talliesById(result)).toEqual(sc.fullTally);
    return;
  }

  // Outside `all`: no abstain row, no names outside the top set.
  expect(result.tallies.some((t) => t.candidateId === null)).toBe(false);
  for (const hidden of sc.hiddenIds) {
    expect(ids).not.toContain(hidden);
  }

  if (level === 'none') {
    // No tallies, no names, no counts.
    expect(result.tallies).toEqual([]);
    expect(findKeyPaths(result, 'count')).toEqual([]);
    expect(findKeyPaths(result, 'candidateId')).toEqual([]);
    expect(findKeyPaths(result, 'candidateName')).toEqual([]);
    // No outcome either: whether anyone was elected is withheld.
    if (result.electionType === 'by_election') {
      expect(result.selection).toBeNull();
    } else {
      expect(result.hasMajority).toBeNull();
    }
    return;
  }

  // top / top_no_count: exactly the top names.
  expect(result.tallies.map((t) => t.candidateId).sort()).toEqual([...sc.topIds].sort());

  if (level === 'top') {
    for (const t of result.tallies) {
      expect(t.count).toBe(sc.fullTally.get(t.candidateId));
    }
    return;
  }

  // top_no_count: no non-zero count anywhere in the payload.
  const counts = collectValues(result, 'count');
  expect(counts.length).toBeGreaterThan(0);
  expect(counts.every((c) => c === 0)).toBe(true);
}

describe.each([
  ['officer', officerScenario],
  ['by-election', byElectionScenario],
  ['by-election re-vote', byElectionReVoteScenario],
] as const)('disclosure redaction (%s)', (_label, makeScenario) => {
  describe.each(LEVELS)('level %s', (level) => {
    it('latest result, round log and round_ended broadcast reveal only what the level permits', async () => {
      const sc = await makeScenario();
      const broadcastResult = await reveal(sc, level);

      expect(broadcastResult).toBeDefined();
      expectRedacted(sc, level, broadcastResult!);

      for (const viewer of [sc.s.voters[1], sc.s.teller]) {
        const state: ElectionState = await sc.s.callerFor(viewer).election.get();

        // Latest-result path
        expect(state.result).toBeDefined();
        expectRedacted(sc, level, state.result!);

        // Round-log path
        expect(state.roundLog).toHaveLength(1);
        const logResult = state.roundLog[0].result;
        if (level === 'none') {
          expect(logResult).toBeNull();
        } else {
          expectRedacted(sc, level, logResult!);
        }

        // Teller and voter receive the same thing after disclosure.
        expect(state.result).toEqual(broadcastResult);
      }
    });
  });
});

// Order of names must not carry information the level hides. Two rounds that
// differ only in cast order (or, under top_no_count, only in counts) must
// produce identically ordered payloads.
describe('disclosure ordering', () => {
  async function revealed(
    level: DisclosureLevel,
    setup: (s: Seeded) => Promise<void>,
    seedOpts: Parameters<typeof seed>[0]
  ) {
    const s = await seed(seedOpts);
    await setup(s);
    await reveal({ s, topIds: [], hiddenIds: [], fullTally: new Map() }, level);
    return (await s.callerFor(s.voters[0]).election.get()).result!;
  }
  const names = (ts: { candidateName: string | null }[]) => ts.map((t) => t.candidateName);

  it('tied names are not listed in the order their first ballots were cast', async () => {
    // Officer, `all`: three names with one vote each. Insertion order would
    // map each name to a voter whose cast time is visible via vote_status.
    const forward = await revealed(
      'all',
      async (s) => cast(s, [s.voters[2].id, s.voters[1].id, s.voters[0].id]),
      { voters: 3 }
    );
    const backward = await revealed(
      'all',
      async (s) => cast(s, [s.voters[0].id, s.voters[1].id, s.voters[2].id]),
      { voters: 3 }
    );
    expect(names(forward.tallies)).toEqual(names(backward.tallies));
  });

  it('top_no_count (by-election) does not rank the elected by votes', async () => {
    const opts = {
      voters: 5,
      electionType: 'by_election' as const,
      vacancyCount: 2,
      candidates: [{ name: 'X' }, { name: 'Y' }, { name: 'Z' }],
    };
    const xAhead = await revealed(
      'top_no_count',
      async (s) => {
        const [x, y, z] = s.candidates.map((c) => c.id);
        await cast(s, [[x, y], [x, y], [x, y], [x, y], [x, z]]);
      },
      opts
    );
    const yAhead = await revealed(
      'top_no_count',
      async (s) => {
        const [x, y, z] = s.candidates.map((c) => c.id);
        await cast(s, [[x, y], [x, y], [x, y], [x, y], [y, z]]);
      },
      opts
    );
    expect(names(xAhead.tallies)).toEqual(names(yAhead.tallies));
    if (xAhead.electionType !== 'by_election' || yAhead.electionType !== 'by_election') {
      throw new Error('expected by-election results');
    }
    expect(xAhead.selection?.outcome).toBe('decisive');
    expect(yAhead.selection?.outcome).toBe('decisive');
    const winners = (r: typeof xAhead) =>
      r.selection?.outcome === 'decisive' ? names(r.selection.winners) : [];
    expect(winners(xAhead)).toEqual(winners(yAhead));
  });
});

describe('officer `none` carries no outcome', () => {
  // Same body, same number of ballots; one round elects someone, one doesn't.
  // Under `none` every voter-facing view must be indistinguishable.
  async function noneViews(elects: boolean) {
    const s = await seed({ voters: 4 });
    const [a, b] = [s.voters[0].id, s.voters[1].id];
    await cast(s, elects ? [a, a, a, b] : [a, a, b, b]);
    const broadcast = await reveal({ s, topIds: [], hiddenIds: [], fullTally: new Map() }, 'none');
    const state = await s.callerFor(s.voters[2]).election.get();
    const strip = (r: RoundResult | null | undefined) =>
      r ? { ...r, round: { disclosureLevel: r.round.disclosureLevel } } : r;
    return {
      broadcast: strip(broadcast),
      latest: strip(state.result),
      log: state.roundLog.map((e) => strip(e.result)),
    };
  }

  it('sends hasMajority: null on election.get, the log and round_ended', async () => {
    for (const elects of [true, false]) {
      const views = await noneViews(elects);
      expect(views.broadcast).toMatchObject({ electionType: 'officer', hasMajority: null });
      expect(views.latest).toMatchObject({ electionType: 'officer', hasMajority: null });
      // The log withholds the whole result under `none`.
      expect(views.log).toEqual([null]);
    }
  });

  it('a round that elected someone looks the same as one that did not', async () => {
    expect(await noneViews(true)).toEqual(await noneViews(false));
  });
});

describe('round.end top_no_count majority check (officer)', () => {
  it('rejects top_no_count when only abstentions have a majority', async () => {
    const s = await seed({ voters: 4 });
    await cast(s, [null, null, null, s.teller.id]);
    const teller = s.callerFor(s.teller);
    await teller.round.closeVoting({ roundId: s.round!.id });

    await expectTRPCError(
      teller.round.end({ roundId: s.round!.id, disclosureLevel: 'top_no_count' }),
      'BAD_REQUEST'
    );
  });

  it('allows top_no_count when a name has a majority', async () => {
    const s = await seed({ voters: 4 });
    await cast(s, [s.teller.id, s.teller.id, s.teller.id, null]);
    const teller = s.callerFor(s.teller);
    await teller.round.closeVoting({ roundId: s.round!.id });

    await expect(
      teller.round.end({ roundId: s.round!.id, disclosureLevel: 'top_no_count' })
    ).resolves.toEqual({ success: true });
  });
});

describe('a re-vote needed after "don\u2019t disclose" (by-election)', () => {
  const REVOTE_KEY = 'undisclosedRevote';

  it('every teller learns of it, without counts; voters and broadcasts do not', async () => {
    // X 4 elected; Y and Z tied at 2 for the other vacancy.
    const s = await seed({
      voters: 4,
      electionType: 'by_election',
      vacancyCount: 2,
      candidates: [{ name: 'X' }, { name: 'Y' }, { name: 'Z' }],
    });
    const [x, y, z] = s.candidates.map((c) => c.id);
    await cast(s, [[x, y], [x, y], [x, z], [x, z]]);
    const secondTeller = s.voters[3];
    await s.callerFor(s.teller).election.promoteToTeller({ participantId: secondTeller.id });

    const broadcast = vi.spyOn(sseManager, 'broadcast');
    const teller = s.callerFor(s.teller);
    await teller.round.closeVoting({ roundId: s.round!.id });
    await teller.round.end({ roundId: s.round!.id, disclosureLevel: 'none' });

    for (const viewer of [s.teller, { ...secondTeller, role: 'teller' as const }]) {
      const state = await s.callerFor(viewer).election.get();
      expect(state.undisclosedRevote).toEqual({
        roundId: s.round!.id,
        candidateIds: expect.arrayContaining([y, z]),
        vacancyCount: 1,
      });
      expect(state.undisclosedRevote!.candidateIds).toHaveLength(2);
      // The shared result itself is still withheld from tellers too.
      expect(state.result).toMatchObject({ tallies: [], selection: null });
      expect(state.roundLog[0].result).toBeNull();
    }

    const voterState = await s.callerFor(s.voters[0]).election.get();
    expect(voterState.undisclosedRevote).toBeUndefined();
    const payloads = broadcast.mock.calls.map((c) => c[2]);
    expect(findKeyPaths(payloads, REVOTE_KEY)).toEqual([]);
    for (const id of [y, z]) expect(JSON.stringify(payloads)).not.toContain(id);
  });

  it('is absent when everyone was elected outright', async () => {
    const sc = await byElectionScenario();
    await reveal(sc, 'none');
    const state = await sc.s.callerFor(sc.s.teller).election.get();
    expect(state.undisclosedRevote).toBeUndefined();
  });
});
