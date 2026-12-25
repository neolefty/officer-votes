import { getRevoteNeeded } from '@officer-election/shared';
import type { ElectionState, RevoteNeeded } from '@officer-election/shared';

/** A by-election re-vote waiting to be started: whose names it lists, and how
 *  many vacancies are still open, which it fills. */
export interface RevoteRequest {
  /** The round that left the vacancies open. */
  roundId: string;
  names: { id: string; name: string }[];
  vacancyCount: number;
}

/**
 * The re-vote still needed, if any, after the latest shared round. Cancelled
 * rounds don't count, so cancelling a re-vote leaves it outstanding.
 *
 * Under the `none` disclosure level the shared result withholds the outcome, so
 * the server tells tellers separately, in `undisclosedRevote`.
 */
export function getOutstandingRevote(state: ElectionState): RevoteRequest | null {
  const { election } = state;
  if (election.electionType !== 'by_election') return null;
  if (state.currentRound || state.pendingRound) return null;

  // The log is newest first.
  const latest = state.roundLog.find((e) => e.round.status === 'revealed');
  if (!latest) return null;
  const { round, result } = latest;

  let needed: RevoteNeeded | null = null;
  if (round.disclosureLevel === 'none') {
    if (state.undisclosedRevote?.roundId === round.id) needed = state.undisclosedRevote;
  } else if (result?.electionType === 'by_election' && result.selection) {
    needed = getRevoteNeeded(result.selection, round.eligibleCandidateIds, result.vacancyCount);
  }
  if (!needed) return null;
  const { candidateIds, vacancyCount } = needed;

  // The server refuses a re-vote listing a name removed since; use current names.
  const names = election.candidates
    .filter((c) => c.removedAt === null && candidateIds.includes(c.id))
    .map((c) => ({ id: c.id, name: c.name }));
  return names.length > 0 ? { roundId: round.id, names, vacancyCount } : null;
}
