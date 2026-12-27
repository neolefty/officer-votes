import { getRevoteNeeded } from '@officer-election/shared';
import type { ElectionState, Round } from '@officer-election/shared';

export interface SummaryName {
  id: string;
  name: string;
}

/** Where a by-election that has gone to a re-vote stands overall. */
export interface ByElectionSummary {
  /** Everyone elected in a shared round, in the order of the rounds. */
  elected: SummaryName[];
  /** More may yet be elected: a re-vote is under way, or vacancies are known to be open. */
  soFar: boolean;
  /** null when some round's results were not shared, so the count is unknown.
   *  `tied` lists those a re-vote is still needed among. */
  vacancies: { total: number; open: number; tied: SummaryName[] } | null;
}

const isRevote = (round: Round) => (round.eligibleCandidateIds?.length ?? 0) > 0;

/**
 * Combines the latest series of shared rounds: the last one that listed every
 * name, and the re-votes after it. Null when there is nothing to combine, or
 * while a fresh round, which starts over, is under way.
 *
 * Reads only the round log, which everyone receives already redacted. Never use
 * the teller-only `pendingResult` or `undisclosedRevote` here.
 */
export function getByElectionSummary(state: ElectionState): ByElectionSummary | null {
  const { election } = state;
  if (election.electionType !== 'by_election') return null;

  const activeRound = state.currentRound ?? state.pendingRound;
  if (activeRound && !isRevote(activeRound)) return null;

  // The log is newest first. Cancelled rounds settled nothing.
  const revealed = state.roundLog.filter((e) => e.round.status === 'revealed');
  const firstIndex = revealed.findIndex((e) => !isRevote(e.round));
  if (firstIndex === -1) return null;
  if (firstIndex === 0 && !activeRound) return null; // one round: its result says it all
  const series = revealed.slice(0, firstIndex + 1).reverse();

  const elected = new Map<string, SummaryName>();
  let total: number | null = null;
  let tiedIds: string[] = [];
  let allShared = true;
  for (const { round, result } of series) {
    if (result?.electionType !== 'by_election' || !result.selection) {
      allShared = false;
      continue;
    }
    const { selection, vacancyCount } = result;
    total ??= vacancyCount; // the first round's; re-votes fill only what is left
    const names =
      selection.outcome === 'decisive'
        ? selection.winners
        : selection.outcome === 'tie'
          ? selection.decisiveWinners
          : [];
    for (const { candidateId: id, candidateName } of names) {
      if (id) elected.set(id, { id, name: candidateName ?? 'Unknown' });
    }
    tiedIds =
      getRevoteNeeded(selection, round.eligibleCandidateIds, vacancyCount)?.candidateIds ?? [];
  }

  // More elected than vacancies: some round was scored for too many, as a re-vote
  // without a stored vacancy count can be. Say nothing rather than add it up wrongly.
  if (allShared && total !== null && elected.size > total) return null;

  // Count, rather than trust a decisive outcome: a round can elect fewer people
  // than it has vacancies without a tie.
  const vacancies =
    allShared && total !== null
      ? {
          total,
          open: total - elected.size,
          tied: tiedIds.map((id) => ({
            id,
            // Includes names since removed from the list, as the result does.
            name: election.candidates.find((c) => c.id === id)?.name ?? 'Unknown',
          })),
        }
      : null;

  const soFar = Boolean(activeRound) || (vacancies !== null && vacancies.open > 0);
  return { elected: [...elected.values()], soFar, vacancies };
}
