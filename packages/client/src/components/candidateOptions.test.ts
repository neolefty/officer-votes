import { describe, it, expect } from 'vitest';
import { getCandidateOptions, toggleName } from './candidateOptions';
import {
  makeByElectionState,
  makeCandidate,
  makeParticipant,
  makeRound,
  makeState,
} from '../test/fixtures';

const names = (options: { name: string }[]) => options.map((o) => o.name);

describe('getCandidateOptions', () => {
  describe('by-election ballot', () => {
    const round = makeRound({ electionType: 'by_election', office: 'Vacancy' });

    it('lists the eligible members by id and name', () => {
      const state = makeByElectionState([makeCandidate('c1', { name: 'Alice' })]);
      expect(getCandidateOptions(state, round)).toEqual([{ id: 'c1', name: 'Alice' }]);
    });

    it('excludes names that have been removed from the list', () => {
      const state = makeByElectionState([
        makeCandidate('c1', { name: 'Alice' }),
        makeCandidate('c2', { name: 'Bob', removedAt: 1700000000000 }),
        makeCandidate('c3', { name: 'Carol' }),
      ]);
      expect(names(getCandidateOptions(state, round))).toEqual(['Alice', 'Carol']);
    });

    it('draws names from the list, not from participants', () => {
      const state = makeByElectionState([makeCandidate('c1', { name: 'Alice' })], {
        participants: [makeParticipant('me', { name: 'Zed' })],
      });
      expect(names(getCandidateOptions(state, round))).toEqual(['Alice']);
    });

    it('restricts a re-vote to the names eligible for that round', () => {
      const state = makeByElectionState([
        makeCandidate('c1', { name: 'Alice' }),
        makeCandidate('c2', { name: 'Bob' }),
        makeCandidate('c3', { name: 'Carol' }),
      ]);
      const reVote = makeRound({ electionType: 'by_election', eligibleCandidateIds: ['c3', 'c1'] });
      expect(names(getCandidateOptions(state, reVote))).toEqual(['Alice', 'Carol']);
    });

    it('leaves a removed name off a re-vote even if the round lists it as eligible', () => {
      const state = makeByElectionState([
        makeCandidate('c1', { name: 'Alice' }),
        makeCandidate('c2', { name: 'Bob', removedAt: 1700000000000 }),
      ]);
      const reVote = makeRound({ electionType: 'by_election', eligibleCandidateIds: ['c1', 'c2'] });
      expect(names(getCandidateOptions(state, reVote))).toEqual(['Alice']);
    });

    it('treats an empty eligible list as no restriction', () => {
      const state = makeByElectionState([
        makeCandidate('c1', { name: 'Alice' }),
        makeCandidate('c2', { name: 'Bob' }),
      ]);
      const open = makeRound({ electionType: 'by_election', eligibleCandidateIds: [] });
      expect(names(getCandidateOptions(state, open))).toEqual(['Alice', 'Bob']);
    });

    it('sorts names case-insensitively, whatever their display order', () => {
      const state = makeByElectionState([
        makeCandidate('c1', { name: 'bob', displayOrder: 0 }),
        makeCandidate('c2', { name: 'Carol', displayOrder: 1 }),
        makeCandidate('c3', { name: 'alice', displayOrder: 2 }),
        makeCandidate('c4', { name: 'Dave', displayOrder: 3 }),
      ]);
      expect(names(getCandidateOptions(state, round))).toEqual(['alice', 'bob', 'Carol', 'Dave']);
    });
  });

  describe('officer ballot', () => {
    const round = makeRound({ electionType: 'officer' });

    it('lists participants, including the voter themself', () => {
      const state = makeState({
        participants: [makeParticipant('me', { name: 'Alice' }), makeParticipant('p2', { name: 'Bob' })],
      });
      expect(getCandidateOptions(state, round).map((o) => o.id)).toEqual(['me', 'p2']);
    });

    it('excludes participants who have been set aside', () => {
      const state = makeState({
        participants: [
          makeParticipant('me', { name: 'Alice' }),
          makeParticipant('p2', { name: 'Bob', disqualifiedAt: 1700000000000 }),
          makeParticipant('p3', { name: 'Carol' }),
        ],
      });
      expect(names(getCandidateOptions(state, round))).toEqual(['Alice', 'Carol']);
    });

    it('marks tellers with a badge and leaves voters without one', () => {
      const state = makeState({
        participants: [
          makeParticipant('me', { name: 'Alice', role: 'teller' }),
          makeParticipant('p2', { name: 'Bob' }),
        ],
      });
      expect(getCandidateOptions(state, round)).toEqual([
        { id: 'me', name: 'Alice', badge: 'Teller' },
        { id: 'p2', name: 'Bob', badge: undefined },
      ]);
    });

    it('sorts names case-insensitively', () => {
      const state = makeState({
        participants: ['bob', 'Carol', 'alice', 'Dave'].map((name) =>
          makeParticipant(`id-${name}`, { name })
        ),
      });
      expect(names(getCandidateOptions(state, round))).toEqual(['alice', 'bob', 'Carol', 'Dave']);
    });

    it('ignores eligibleCandidateIds, which only apply to by-elections', () => {
      const state = makeState({
        participants: [makeParticipant('me', { name: 'Alice' }), makeParticipant('p2', { name: 'Bob' })],
      });
      const restricted = makeRound({ electionType: 'officer', eligibleCandidateIds: ['p2'] });
      expect(names(getCandidateOptions(state, restricted))).toEqual(['Alice', 'Bob']);
    });
  });
});

describe('toggleName', () => {
  it('replaces the choice on a one-name ballot', () => {
    expect(toggleName([], 'a', 1)).toEqual(['a']);
    expect(toggleName(['a'], 'b', 1)).toEqual(['b']);
    expect(toggleName(['a'], 'a', 1)).toEqual(['a']);
  });

  it('adds and takes off names on a ballot for several', () => {
    expect(toggleName(['a'], 'b', 2)).toEqual(['a', 'b']);
    expect(toggleName(['a', 'b'], 'a', 2)).toEqual(['b']);
  });

  it('leaves a full ballot unchanged rather than dropping a choice', () => {
    expect(toggleName(['a', 'b'], 'c', 2)).toEqual(['a', 'b']);
  });
});
