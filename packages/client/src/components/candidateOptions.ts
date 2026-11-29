import type { ElectionState, Round } from '@officer-election/shared';

export interface CandidateOption {
  id: string;
  name: string;
  badge?: string;
}

function byName<T extends { name: string }>(a: T, b: T) {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
}

/** The names a voter may choose from on this round's ballot, in display order. */
export function getCandidateOptions(state: ElectionState, round: Round): CandidateOption[] {
  if (state.election.electionType === 'by_election') {
    let options = state.election.candidates
      .filter((c) => c.removedAt === null)
      .map((c) => ({ id: c.id, name: c.name }));
    if (round.eligibleCandidateIds && round.eligibleCandidateIds.length > 0) {
      const eligible = new Set(round.eligibleCandidateIds);
      options = options.filter((o) => eligible.has(o.id));
    }
    return options.sort(byName);
  }
  return state.participants
    .filter((p) => p.disqualifiedAt === null)
    .map((p) => ({
      id: p.id,
      name: p.name,
      badge: p.role === 'teller' ? 'Teller' : undefined,
    }))
    .sort(byName);
}
