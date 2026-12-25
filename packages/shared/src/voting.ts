import type { VoteTally } from './types.js';

/**
 * One ballot. `candidateId` null = abstain. A ballot naming several people
 * (a by-election round filling several vacancies) carries the rest in
 * `additionalCandidateIds`.
 */
export interface Ballot {
  candidateId: string | null;
  additionalCandidateIds?: string[] | null;
}

/**
 * Count votes by candidate, returning a Map of candidateId -> count.
 * `null` represents an abstention. A ballot naming several people adds one
 * vote for each, so counts can sum to more than the number of ballots.
 */
export function countVotes(ballots: Ballot[]): Map<string | null, number> {
  const counts = new Map<string | null, number>();
  for (const ballot of ballots) {
    for (const id of [ballot.candidateId, ...(ballot.additionalCandidateIds ?? [])]) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * Order tallies by count (most first), breaking ties by name (abstain last),
 * then by id. Never fall back to input order: votes come back in insertion
 * order, so the order of tied names would reveal the order ballots were cast,
 * which participation updates make observable.
 */
export function compareTallies(a: VoteTally, b: VoteTally): number {
  if (a.count !== b.count) return b.count - a.count;
  if (a.candidateName !== b.candidateName) {
    if (a.candidateName === null) return 1;
    if (b.candidateName === null) return -1;
    return a.candidateName < b.candidateName ? -1 : 1;
  }
  if (a.candidateId === b.candidateId) return 0;
  if (a.candidateId === null) return 1;
  if (b.candidateId === null) return -1;
  return a.candidateId < b.candidateId ? -1 : 1;
}

/**
 * Build sorted vote tallies from vote counts. Caller supplies a name lookup
 * so this is mode-agnostic (officer participants vs by-election candidates).
 */
export function buildTallies(
  voteCounts: Map<string | null, number>,
  nameById: ReadonlyMap<string, string>
): VoteTally[] {
  return Array.from(voteCounts.entries())
    .map(([candidateId, count]) => ({
      candidateId,
      candidateName: candidateId ? (nameById.get(candidateId) ?? 'Unknown') : null,
      count,
    }))
    .sort(compareTallies);
}

/**
 * Check if the top vote count constitutes a majority (> 50% of base).
 * Officer-mode only.
 */
export function hasMajority(topCount: number, majorityBase: number): boolean {
  return topCount > majorityBase / 2;
}

/**
 * Minimum votes needed for a majority. Officer-mode only.
 */
export function getMajorityThreshold(majorityBase: number): number {
  return Math.floor(majorityBase / 2) + 1;
}

/**
 * Majority standing of an officer round. This is the single place the rule
 * lives; the teller's review at close, the `top_no_count` check at reveal and
 * every displayed result go through it.
 *
 * - Base = `bodySize` if set, else total votes cast (abstentions included).
 * - `topCount` is the highest count for a name. Abstentions never count toward
 *   a majority, however many there are.
 * - A tie for the most votes is never a majority. When more votes are cast than
 *   `bodySize`, two names can each pass half of it; neither is elected.
 *
 * `bodySize` is the election's current value: correcting it recounts every
 * round, past ones included (see BODY_SIZE_HISTORY_DESIGN.md).
 */
export function getOfficerMajority(
  voteCounts: ReadonlyMap<string | null, number>,
  bodySize: number | null | undefined
): { majorityBase: number; topCount: number; hasMajority: boolean; majorityThreshold: number } {
  let totalVotes = 0;
  let topCount = 0;
  let namesAtTop = 0;
  for (const [candidateId, count] of voteCounts) {
    totalVotes += count;
    if (candidateId === null) continue;
    if (count > topCount) {
      topCount = count;
      namesAtTop = 1;
    } else if (count === topCount) {
      namesAtTop += 1;
    }
  }
  const majorityBase = bodySize || totalVotes;
  return {
    majorityBase,
    topCount,
    hasMajority: namesAtTop === 1 && hasMajority(topCount, majorityBase),
    majorityThreshold: getMajorityThreshold(majorityBase),
  };
}

/**
 * Filter tallies to candidates tied for the top count, excluding abstentions.
 * Officer-mode helper.
 */
export function getTopCandidates(tallies: VoteTally[]): VoteTally[] {
  const actualVotes = tallies.filter((t) => t.candidateId !== null);
  if (actualVotes.length === 0) return [];
  const topCount = actualVotes[0].count;
  return actualVotes.filter((t) => t.count === topCount);
}

/**
 * How many vacancies a by-election round is filling. A re-vote among names
 * tied for the last vacancy (or vacancies) fills only the vacancies still
 * open, which is stored on the round when it starts; rounds without one
 * (first rounds, and rounds created before the column existed) fill all of
 * the election's vacancies.
 */
export function getRoundVacancyCount(
  roundVacancyCount: number | null,
  electionVacancyCount: number | null
): number {
  return roundVacancyCount ?? electionVacancyCount ?? 1;
}

/**
 * How many names each ballot must hold: one for each vacancy the round fills,
 * or every name listed when there are fewer names than vacancies. Always at
 * least 1. Officer rounds fill one office, so pass a vacancy count of 1.
 */
export function getNamesPerBallot(vacancyCount: number, listedNameCount: number): number {
  return Math.max(1, Math.min(vacancyCount, listedNameCount));
}

/**
 * Outcome of a by-election round.
 *
 * - `decisive`: clean win, `winners.length === vacancyCount`.
 * - `tie`: at least the cutoff seat is contested. Some seats may be decided
 *   outright (`decisiveWinners`); the remaining `seatsContested` seats are
 *   fought over by `tiedCandidates` (length >= 2). Triggers a runoff.
 * - `no_votes`: zero non-abstain votes were cast.
 */
export type WinnerSelection =
  | { outcome: 'decisive'; winners: VoteTally[] }
  | {
      outcome: 'tie';
      decisiveWinners: VoteTally[];
      tiedCandidates: VoteTally[];
      seatsContested: number;
    }
  | { outcome: 'no_votes' };

/** Who a needed re-vote lists, and how many vacancies it fills. */
export interface RevoteNeeded {
  candidateIds: string[];
  vacancyCount: number;
}

/**
 * The re-vote a by-election round leaves needed, or null: among those tied, for
 * the vacancies still open; or, when a re-vote itself drew no votes, the same
 * re-vote again. (A first round without votes is simply run again.)
 */
export function getRevoteNeeded(
  selection: WinnerSelection,
  eligibleCandidateIds: string[] | null,
  roundVacancyCount: number
): RevoteNeeded | null {
  if (selection.outcome === 'tie') {
    return {
      candidateIds: selection.tiedCandidates.flatMap((t) => t.candidateId ?? []),
      vacancyCount: selection.seatsContested,
    };
  }
  if (selection.outcome === 'no_votes' && eligibleCandidateIds) {
    return { candidateIds: eligibleCandidateIds, vacancyCount: roundVacancyCount };
  }
  return null;
}

/**
 * Select winners for a by-election round.
 *
 * Algorithm: rank non-abstention tallies by count desc; take the top
 * `vacancyCount`. If the count at the cutoff equals the count just outside
 * it, the cutoff seat(s) are tied — return a `tie` outcome enumerating who
 * already won outright vs. who is competing in the runoff.
 *
 * Tallies are not assumed to be pre-sorted or pre-filtered.
 */
export function selectWinners(tallies: VoteTally[], vacancyCount: number): WinnerSelection {
  if (vacancyCount < 1) {
    throw new Error(`vacancyCount must be >= 1, got ${vacancyCount}`);
  }

  const ranked = tallies
    .filter((t) => t.candidateId !== null && t.count > 0)
    .slice()
    .sort(compareTallies);

  if (ranked.length === 0) {
    return { outcome: 'no_votes' };
  }

  // Fewer candidates with votes than seats: everyone with votes wins outright.
  if (ranked.length <= vacancyCount) {
    return { outcome: 'decisive', winners: ranked };
  }

  const cutoffCount = ranked[vacancyCount - 1].count;
  const nextOutCount = ranked[vacancyCount].count;

  if (cutoffCount > nextOutCount) {
    return { outcome: 'decisive', winners: ranked.slice(0, vacancyCount) };
  }

  const decisiveWinners = ranked.filter((t) => t.count > cutoffCount);
  const tiedCandidates = ranked.filter((t) => t.count === cutoffCount);
  const seatsContested = vacancyCount - decisiveWinners.length;

  return {
    outcome: 'tie',
    decisiveWinners,
    tiedCandidates,
    seatsContested,
  };
}
