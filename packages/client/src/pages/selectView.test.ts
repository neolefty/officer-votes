import { describe, it, expect } from 'vitest';
import type { ElectionState } from '@officer-election/shared';
import { selectDisclosure, selectView, type ViewToggles } from './selectView';
import {
  makeByElectionState,
  makeCandidate,
  makeCloseVotingResult,
  makeOfficerResult,
  makeParticipant,
  makeRound,
  makeState,
  makeTellerState,
} from '../test/fixtures';

const LATEST: ViewToggles = { showLog: false, showLobby: false, changing: false, qrOpen: false };

const votingRound = makeRound({ id: 'r-open', status: 'voting' });
const closedRound = makeRound({ id: 'r-closed', status: 'closed' });
const revealedResult = makeOfficerResult(
  makeRound({ id: 'r-revealed', status: 'revealed', disclosureLevel: 'top' })
);

const setAsideMe = [makeParticipant('me', { name: 'Dana', disqualifiedAt: 1700000000000 })];

describe('selectView', () => {
  describe('with a round open for voting', () => {
    it('shows the ballot to someone who has not voted', () => {
      const view = selectView(makeState({ currentRound: votingRound }), LATEST);
      expect(view.main).toEqual({ kind: 'ballot', round: votingRound, mode: 'vote' });
    });

    it('shows the waiting view to someone who has voted', () => {
      const view = selectView(makeState({ currentRound: votingRound, hasVoted: true }), LATEST);
      expect(view.main).toEqual({ kind: 'waiting', round: votingRound });
    });

    it('shows the ballot in change mode once a voter chooses to change their vote', () => {
      const view = selectView(makeState({ currentRound: votingRound, hasVoted: true }), {
        ...LATEST,
        changing: true,
      });
      expect(view.main).toEqual({ kind: 'ballot', round: votingRound, mode: 'change' });
    });

    it('ignores change mode for someone who has no vote to change', () => {
      const view = selectView(makeState({ currentRound: votingRound, hasVoted: false }), {
        ...LATEST,
        changing: true,
      });
      expect(view.main).toEqual({ kind: 'ballot', round: votingRound, mode: 'vote' });
    });

    it('shows the closing-time banner', () => {
      const view = selectView(makeState({ currentRound: votingRound }), LATEST);
      expect(view.showClosingTimeBanner).toBe(true);
    });

    it('prefers the open round over an earlier result', () => {
      const view = selectView(
        makeState({ currentRound: votingRound, result: revealedResult }),
        LATEST
      );
      expect(view.main.kind).toBe('ballot');
    });
  });

  describe('for a participant who has been set aside', () => {
    it('shows the notice with their name instead of a ballot', () => {
      const view = selectView(
        makeState({ participants: setAsideMe, currentRound: votingRound }),
        LATEST
      );
      expect(view.main).toEqual({ kind: 'set_aside', name: 'Dana' });
    });

    it('never shows a ballot, whatever the vote and change flags say', () => {
      for (const hasVoted of [false, true]) {
        for (const changing of [false, true]) {
          const view = selectView(
            makeState({ participants: setAsideMe, currentRound: votingRound, hasVoted }),
            { ...LATEST, changing }
          );
          expect(view.main.kind).toBe('set_aside');
        }
      }
    });

    it('hides the closing-time banner', () => {
      const view = selectView(
        makeState({ participants: setAsideMe, currentRound: votingRound }),
        LATEST
      );
      expect(view.showClosingTimeBanner).toBe(false);
    });

    it('shows the notice between rounds too, in place of results or the lobby', () => {
      const states = [
        makeState({ participants: setAsideMe }),
        makeState({ participants: setAsideMe, pendingRound: closedRound }),
        makeState({ participants: setAsideMe, result: revealedResult }),
      ];
      for (const state of states) {
        expect(selectView(state, LATEST).main.kind).toBe('set_aside');
      }
    });

    it('can still open the participant list and the log', () => {
      const state = makeState({ participants: setAsideMe, currentRound: votingRound });
      expect(selectView(state, { ...LATEST, showLobby: true }).main.kind).toBe('participants');
      expect(selectView(state, { ...LATEST, showLog: true }).main.kind).toBe('log');
    });
  });

  describe('with no round open', () => {
    it('shows the preparing-results view while a closed round is undisclosed', () => {
      const view = selectView(makeState({ pendingRound: closedRound }), LATEST);
      expect(view.main).toEqual({ kind: 'preparing_results', round: closedRound });
    });

    it('prefers the preparing-results view over an earlier result', () => {
      const view = selectView(
        makeState({ pendingRound: closedRound, result: revealedResult }),
        LATEST
      );
      expect(view.main.kind).toBe('preparing_results');
    });

    it('shows the latest result once it has been shared', () => {
      const view = selectView(makeState({ result: revealedResult }), LATEST);
      expect(view.main).toEqual({ kind: 'result', result: revealedResult });
    });

    it('shows the lobby before any round has a result', () => {
      const view = selectView(makeState(), LATEST);
      expect(view.main).toEqual({ kind: 'lobby' });
    });

    it('does not show the closing-time banner', () => {
      const view = selectView(makeState({ pendingRound: closedRound }), LATEST);
      expect(view.showClosingTimeBanner).toBe(false);
    });
  });

  describe('while a closed round awaits sharing', () => {
    const pendingResult = makeCloseVotingResult();
    const tellerState = makeTellerState({ pendingRound: closedRound, pendingResult });

    it('shows a teller the review with the full tally', () => {
      expect(selectView(tellerState, LATEST).main).toEqual({
        kind: 'teller_review',
        round: closedRound,
        results: pendingResult,
        selectedDisclosure: selectDisclosure(pendingResult, undefined),
      });
    });

    it('highlights the option a teller picked', () => {
      const view = selectView({ ...tellerState, pendingDisclosure: 'all' }, LATEST);
      expect(view.main).toMatchObject({ kind: 'teller_review', selectedDisclosure: 'all' });
    });

    it('prefers the review over an earlier result', () => {
      const view = selectView({ ...tellerState, result: revealedResult }, LATEST);
      expect(view.main.kind).toBe('teller_review');
    });

    it('keeps the teller controls (Cancel Round) below the review', () => {
      expect(selectView(tellerState, LATEST).showTellerControls).toBe(true);
    });

    it('shows a voter in the same round the preparing-results view', () => {
      const view = selectView(makeState({ pendingRound: closedRound }), LATEST);
      expect(view.main).toEqual({ kind: 'preparing_results', round: closedRound });
    });

    it('never shows a voter the review, even if a tally were present', () => {
      const leaked = { ...tellerState, isTeller: false };
      expect(selectView(leaked, LATEST).main.kind).toBe('preparing_results');
    });

    it('shows a teller the preparing-results view until the tally arrives', () => {
      const view = selectView(makeTellerState({ pendingRound: closedRound }), LATEST);
      expect(view.main.kind).toBe('preparing_results');
    });

    it('still lets a teller open the log or the participant list', () => {
      expect(selectView(tellerState, { ...LATEST, showLog: true }).main.kind).toBe('log');
      expect(selectView(tellerState, { ...LATEST, showLobby: true }).main.kind).toBe(
        'participants'
      );
    });
  });

  describe('by-election summary', () => {
    const first = makeRound({
      id: 'r1',
      electionType: 'by_election',
      status: 'revealed',
      disclosureLevel: 'top',
    });
    const tally = (id: string) => ({ candidateId: id, candidateName: id, count: 1 });
    const firstResult = {
      electionType: 'by_election' as const,
      round: first,
      tallies: [],
      totalVotes: 2,
      vacancyCount: 1,
      selection: {
        outcome: 'tie' as const,
        decisiveWinners: [],
        tiedCandidates: [tally('ana'), tally('ben')],
        seatsContested: 1,
      },
    };
    const revote = makeRound({
      id: 'r2',
      electionType: 'by_election',
      eligibleCandidateIds: ['ana', 'ben'],
      vacancyCount: 1,
    });
    const closedRevote = { ...revote, status: 'closed' as const };
    const sharedRevote = { ...revote, status: 'revealed' as const, disclosureLevel: 'top' as const };
    const revoteResult = {
      ...firstResult,
      round: sharedRevote,
      selection: { outcome: 'decisive' as const, winners: [tally('ana')] },
    };
    const make = (overrides: Partial<ElectionState>) =>
      makeByElectionState([makeCandidate('ana'), makeCandidate('ben')], {
        roundLog: [{ round: first, result: firstResult }],
        ...overrides,
      });
    const show = (state: ElectionState, toggles = LATEST) => {
      const view = selectView(state, toggles);
      return [view.main.kind, view.byElectionSummary !== null];
    };

    it('appears on every voter screen of a re-vote, and with its result', () => {
      const voted = make({ currentRound: revote, hasVoted: true });
      expect(show(make({ currentRound: revote }))).toEqual(['ballot', true]);
      expect(show(voted)).toEqual(['waiting', true]);
      expect(show(voted, { ...LATEST, changing: true })).toEqual(['ballot', true]);
      expect(show(make({ pendingRound: closedRevote }))).toEqual(['preparing_results', true]);
      const done = make({
        result: revoteResult,
        roundLog: [
          { round: sharedRevote, result: revoteResult },
          { round: first, result: firstResult },
        ],
      });
      expect(show(done)).toEqual(['result', true]);
    });

    it('stays off the log, participants, set-aside and teller review screens', () => {
      const state = make({ currentRound: revote });
      expect(show(state, { ...LATEST, showLog: true })).toEqual(['log', false]);
      expect(show(state, { ...LATEST, showLobby: true })).toEqual(['participants', false]);
      expect(show({ ...state, participants: setAsideMe })).toEqual(['set_aside', false]);
      const review = make({
        isTeller: true,
        pendingRound: closedRevote,
        pendingResult: {
          electionType: 'by_election',
          tallies: [],
          totalVotes: 0,
          selection: { outcome: 'no_votes' },
          vacancyCount: 1,
        },
      });
      expect(show(review)).toEqual(['teller_review', false]);
    });

    it('is absent when a single result already says everything', () => {
      expect(show(make({ result: firstResult }))).toEqual(['result', false]);
    });
  });

  describe('header toggles', () => {
    it('shows the log over everything else', () => {
      const view = selectView(makeState({ currentRound: votingRound }), {
        showLog: true,
        showLobby: true,
        changing: true,
        qrOpen: true,
      });
      expect(view.main).toEqual({ kind: 'log' });
    });

    it('shows the participant list in place of the ballot', () => {
      const view = selectView(makeState({ currentRound: votingRound }), {
        ...LATEST,
        showLobby: true,
      });
      expect(view.main).toEqual({ kind: 'participants' });
    });

    it('hides the closing-time banner while the log or participant list is open', () => {
      const state = makeState({ currentRound: votingRound });
      expect(selectView(state, { ...LATEST, showLog: true }).showClosingTimeBanner).toBe(false);
      expect(selectView(state, { ...LATEST, showLobby: true }).showClosingTimeBanner).toBe(false);
    });
  });

  describe('teller controls', () => {
    it('are shown to a teller', () => {
      const state = makeState({ isTeller: true, currentRound: votingRound });
      expect(selectView(state, LATEST).showTellerControls).toBe(true);
    });

    it('are never shown to a voter', () => {
      const states = [
        makeState(),
        makeState({ currentRound: votingRound }),
        makeState({ pendingRound: closedRound }),
        makeState({ result: revealedResult }),
      ];
      for (const state of states) {
        expect(selectView(state, LATEST).showTellerControls).toBe(false);
        expect(selectView(state, { ...LATEST, showLobby: true }).showTellerControls).toBe(false);
      }
    });

    it('stay available on the participant list but not on the log', () => {
      const state = makeState({ isTeller: true });
      expect(selectView(state, { ...LATEST, showLobby: true }).showTellerControls).toBe(true);
      expect(selectView(state, { ...LATEST, showLog: true }).showTellerControls).toBe(false);
    });
  });

  it('returns the signed-in participant, or undefined when they are not listed', () => {
    const me = makeParticipant('me', { name: 'Dana' });
    expect(selectView(makeState({ participants: [me] }), LATEST).me).toEqual(me);
    expect(selectView(makeState({ participants: [] }), LATEST).me).toBeUndefined();
  });

  describe('with the invite QR page open', () => {
    const QR: ViewToggles = { ...LATEST, qrOpen: true };
    const pending = { pendingRound: closedRound, pendingResult: makeCloseVotingResult() };

    it('keeps it up for a teller through every stage of a round', () => {
      const stages = [
        {},
        { currentRound: votingRound },
        { currentRound: votingRound, hasVoted: true },
        pending,
        { result: revealedResult },
      ];
      for (const stage of stages) {
        expect(selectView(makeTellerState(stage), QR).showInviteQr).toBe(true);
      }
    });

    it('shows it to a voter over the lobby and the Participants tab', () => {
      expect(selectView(makeState(), QR).showInviteQr).toBe(true);
      expect(
        selectView(makeState({ result: revealedResult }), { ...QR, showLobby: true }).showInviteQr
      ).toBe(true);
    });

    it('gives way to the ballot when a round starts for a voter', () => {
      const view = selectView(makeState({ currentRound: votingRound }), QR);
      expect(view.showInviteQr).toBe(false);
      expect(view.main.kind).toBe('ballot');
    });

    it('follows the current role if it changes mid-round', () => {
      expect(selectView(makeTellerState({ currentRound: votingRound }), QR).showInviteQr).toBe(true);
      expect(selectView(makeState({ currentRound: votingRound }), QR).showInviteQr).toBe(false);
    });

    it('stays closed unless it was opened', () => {
      expect(selectView(makeTellerState(), LATEST).showInviteQr).toBe(false);
      expect(selectView(makeState(), LATEST).showInviteQr).toBe(false);
    });
  });
});

describe('selectDisclosure', () => {
  const majority = makeCloseVotingResult();
  const noMajority = { ...majority, hasMajority: false };
  const byElection = {
    electionType: 'by_election' as const,
    tallies: [],
    totalVotes: 0,
    selection: { outcome: 'no_votes' as const },
    vacancyCount: 1,
  };

  it('defaults to announcing who was elected when an officer round has a majority', () => {
    expect(selectDisclosure(majority, null)).toBe('top_no_count');
  });

  it('defaults to most votes with counts when there is no majority', () => {
    expect(selectDisclosure(noMajority, undefined)).toBe('top');
  });

  it('defaults a by-election to counts', () => {
    expect(selectDisclosure(byElection, null)).toBe('top');
  });

  it('follows the option a teller picked', () => {
    expect(selectDisclosure(majority, 'none')).toBe('none');
    expect(selectDisclosure(byElection, 'top_no_count')).toBe('top_no_count');
  });

  it('highlights nothing when the pick needs a majority the round no longer has', () => {
    expect(selectDisclosure(noMajority, 'top_no_count')).toBeNull();
  });
});
