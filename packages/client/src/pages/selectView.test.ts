import { describe, it, expect } from 'vitest';
import { selectView, type ViewToggles } from './selectView';
import { makeOfficerResult, makeParticipant, makeRound, makeState } from '../test/fixtures';

const LATEST: ViewToggles = { showLog: false, showLobby: false, changing: false };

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

  describe('header toggles', () => {
    it('shows the log over everything else', () => {
      const view = selectView(makeState({ currentRound: votingRound }), {
        showLog: true,
        showLobby: true,
        changing: true,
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
});
