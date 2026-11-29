import type { ElectionState, Participant, Round, RoundResult } from '@officer-election/shared';

/** The header toggles and change-vote flag held in Election's component state. */
export interface ViewToggles {
  showLog: boolean;
  showLobby: boolean;
  /** The voter pressed "Change vote" and has not yet submitted or cancelled. */
  changing: boolean;
}

export type MainView =
  | { kind: 'log' }
  | { kind: 'participants' }
  // This participant entry has been set aside: a notice, never a ballot.
  | { kind: 'set_aside'; name: string }
  | { kind: 'ballot'; round: Round; mode: 'vote' | 'change' }
  | { kind: 'waiting'; round: Round }
  // Voting has closed but the teller has not yet shared the results.
  | { kind: 'preparing_results'; round: Round }
  | { kind: 'result'; result: RoundResult }
  | { kind: 'lobby' };

export interface ElectionView {
  /** The signed-in participant, if present in the participant list. */
  me: Participant | undefined;
  main: MainView;
  showClosingTimeBanner: boolean;
  showTellerControls: boolean;
}

/**
 * Decides what a person sees on the election page. Pure: everything it needs
 * comes from the server state and the page's own toggles.
 */
export function selectView(state: ElectionState, toggles: ViewToggles): ElectionView {
  const { showLog, showLobby } = toggles;
  const me = state.participants.find((p) => p.id === state.currentParticipantId);
  const amDisqualified = me?.disqualifiedAt != null;

  return {
    me,
    main: selectMainView(state, toggles, me, amDisqualified),
    showClosingTimeBanner:
      state.currentRound !== null && !showLog && !showLobby && !amDisqualified,
    showTellerControls: state.isTeller && !showLog,
  };
}

function selectMainView(
  state: ElectionState,
  { showLog, showLobby, changing }: ViewToggles,
  me: Participant | undefined,
  amDisqualified: boolean
): MainView {
  if (showLog) return { kind: 'log' };
  if (showLobby) return { kind: 'participants' };
  if (amDisqualified) return { kind: 'set_aside', name: me?.name ?? '' };
  if (state.currentRound) {
    const round = state.currentRound;
    if (!state.hasVoted) return { kind: 'ballot', round, mode: 'vote' };
    return changing ? { kind: 'ballot', round, mode: 'change' } : { kind: 'waiting', round };
  }
  if (state.pendingRound) return { kind: 'preparing_results', round: state.pendingRound };
  if (state.result) return { kind: 'result', result: state.result };
  return { kind: 'lobby' };
}
