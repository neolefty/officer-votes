import { describe, it, expect } from 'vitest';
import type { CloseVotingResult, WinnerSelection } from '@officer-election/shared';
import { makeCloseVotingResult } from '../test/fixtures';
import { getShareLabel } from './shareLabel';

const officer = makeCloseVotingResult();
const byElection = (selection: WinnerSelection): CloseVotingResult => ({
  electionType: 'by_election',
  tallies: [],
  totalVotes: 0,
  selection,
  vacancyCount: 2,
});
const alice = { candidateId: 'alice', candidateName: 'Alice', count: 3 };
const bob = { candidateId: 'bob', candidateName: 'Bob', count: 2 };
const carol = { candidateId: 'carol', candidateName: 'Carol', count: 2 };

describe('getShareLabel', () => {
  it('names each option of an officer round', () => {
    expect(getShareLabel(officer, 'top')).toBe('Share: most votes, with counts');
    expect(getShareLabel(officer, 'top_no_count')).toBe('Share: who was elected, without counts');
    expect(getShareLabel(officer, 'all')).toBe('Share: all results');
    expect(getShareLabel(officer, 'none')).toBe('Finish without sharing results');
  });

  it('asks for a choice when nothing is highlighted', () => {
    expect(getShareLabel(officer, null)).toBe('Choose an option to share');
  });

  it('follows the outcome of a by-election round', () => {
    const decisive = byElection({ outcome: 'decisive', winners: [alice] });
    expect(getShareLabel(decisive, 'top')).toBe('Share: who was elected, with counts');
    expect(getShareLabel(decisive, 'top_no_count')).toBe('Share: who was elected, without counts');

    const tie = { outcome: 'tie' as const, tiedCandidates: [bob, carol], seatsContested: 1 };
    expect(getShareLabel(byElection({ ...tie, decisiveWinners: [] }), 'top')).toBe(
      'Share: who tied, with counts'
    );
    expect(getShareLabel(byElection({ ...tie, decisiveWinners: [alice] }), 'top_no_count')).toBe(
      'Share: who was elected and who tied, without counts'
    );

    expect(getShareLabel(byElection({ outcome: 'no_votes' }), 'top')).toBe(
      'Share: no votes were cast'
    );
  });
});
