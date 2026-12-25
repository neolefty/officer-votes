import { getRoundVacancyCount } from '@officer-election/shared';
import type { ElectionState } from '@officer-election/shared';

/** A by-election re-vote waiting to be started: whose names it lists, and how
 *  many vacancies are still open, which it fills. */
export interface RevoteRequest {
  /** The round that left the vacancies open. */
  roundId: string;
  names: { id: string; name: string }[];
  vacancyCount: number;
}

/**
 * The re-vote still needed, if any: the latest shared round ended in a tie, or
 * was itself a re-vote in which nobody received a vote. Cancelled rounds don't
 * count, so cancelling a re-vote leaves it outstanding.
 *
 * Under the `none` disclosure level the server withholds the outcome from
 * everyone, so only the teller who shared that round (`sharedTie`, held in
 * their page) still knows of the tie.
 */
export function getOutstandingRevote(
  state: ElectionState,
  sharedTie: RevoteRequest | null
): RevoteRequest | null {
  const { election } = state;
  if (election.electionType !== 'by_election') return null;
  if (state.currentRound || state.pendingRound) return null;

  // The log is newest first.
  const latest = state.roundLog.find((e) => e.round.status === 'revealed');
  if (!latest) return null;
  const { round, result } = latest;

  let ids: (string | null)[];
  let vacancyCount: number;
  if (round.disclosureLevel === 'none') {
    if (sharedTie?.roundId !== round.id) return null;
    ids = sharedTie.names.map((n) => n.id);
    vacancyCount = sharedTie.vacancyCount;
  } else if (result?.electionType !== 'by_election' || !result.selection) {
    return null;
  } else if (result.selection.outcome === 'tie') {
    ids = result.selection.tiedCandidates.map((t) => t.candidateId);
    vacancyCount = result.selection.seatsContested;
  } else if (result.selection.outcome === 'no_votes' && round.eligibleCandidateIds) {
    ids = round.eligibleCandidateIds;
    vacancyCount = getRoundVacancyCount(round.vacancyCount, election.vacancyCount);
  } else {
    return null;
  }

  // The server refuses a re-vote listing a name removed since; use current names.
  const names = election.candidates
    .filter((c) => c.removedAt === null && ids.includes(c.id))
    .map((c) => ({ id: c.id, name: c.name }));
  return names.length > 0 ? { roundId: round.id, names, vacancyCount } : null;
}
