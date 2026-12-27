import type {
  CloseVotingResult,
  DisclosureLevel,
  ElectionState,
  Participant,
  Round,
  RoundResult,
} from '@officer-election/shared';
import { getByElectionSummary, type ByElectionSummary } from '../components/byElectionSummary';

/** The header toggles and change-vote flag held in Election's component state. */
export interface ViewToggles {
  showLog: boolean;
  showLobby: boolean;
  /** The voter pressed "Change vote" and has not yet submitted or cancelled. */
  changing: boolean;
  /** They opened the invite QR page and have not closed it. */
  qrOpen: boolean;
}

export type MainView =
  | { kind: 'log' }
  | { kind: 'participants' }
  // This participant entry has been set aside: a notice, never a ballot.
  | { kind: 'set_aside'; name: string }
  | { kind: 'ballot'; round: Round; mode: 'vote' | 'change' }
  | { kind: 'waiting'; round: Round }
  // Voting has closed: a teller reviews the full tally and chooses what to share.
  // `selectedDisclosure` is the option highlighted on every teller's screen, or
  // null when a teller has to choose again.
  | {
      kind: 'teller_review';
      round: Round;
      results: CloseVotingResult;
      selectedDisclosure: DisclosureLevel | null;
    }
  // Voting has closed but the tellers have not yet shared the results.
  | { kind: 'preparing_results'; round: Round }
  | { kind: 'result'; result: RoundResult }
  | { kind: 'lobby' };

export interface ElectionView {
  /** The signed-in participant, if present in the participant list. */
  me: Participant | undefined;
  main: MainView;
  /** Shown above `main`: the overall standing of a by-election with re-votes. */
  byElectionSummary: ByElectionSummary | null;
  showClosingTimeBanner: boolean;
  showTellerControls: boolean;
  /** The full-screen invite QR page, which covers everything else. */
  showInviteQr: boolean;
}

// Not the tellers' review: it is about the round being shared.
const SUMMARY_VIEWS: MainView['kind'][] = ['ballot', 'waiting', 'preparing_results', 'result'];

/**
 * Decides what a person sees on the election page. Pure: everything it needs
 * comes from the server state and the page's own toggles.
 */
export function selectView(state: ElectionState, toggles: ViewToggles): ElectionView {
  const { showLog, showLobby, qrOpen } = toggles;
  const me = state.participants.find((p) => p.id === state.currentParticipantId);
  const amDisqualified = me?.disqualifiedAt != null;

  const main = selectMainView(state, toggles, me, amDisqualified);

  return {
    me,
    main,
    byElectionSummary: SUMMARY_VIEWS.includes(main.kind) ? getByElectionSummary(state) : null,
    showClosingTimeBanner:
      state.currentRound !== null && !showLog && !showLobby && !amDisqualified,
    showTellerControls: state.isTeller && !showLog,
    // A teller may be projecting the QR page, so only they close it: the private
    // review must never take its place unasked. For a voter it is part of the
    // lobby and gives way with it, so they get their ballot.
    showInviteQr:
      qrOpen && (state.isTeller || main.kind === 'lobby' || main.kind === 'participants'),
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
  if (state.pendingRound) {
    // The server sends `pendingResult` to tellers only; check both so a voter
    // never lands on the review even if it somehow arrived.
    if (state.isTeller && state.pendingResult) {
      return {
        kind: 'teller_review',
        round: state.pendingRound,
        results: state.pendingResult,
        selectedDisclosure: selectDisclosure(state.pendingResult, state.pendingDisclosure),
      };
    }
    return { kind: 'preparing_results', round: state.pendingRound };
  }
  if (state.result) return { kind: 'result', result: state.result };
  return { kind: 'lobby' };
}

/** Officer rounds can share "who was elected only" just when someone has a majority. */
export function isDisclosureAvailable(results: CloseVotingResult, level: DisclosureLevel): boolean {
  return !(results.electionType === 'officer' && level === 'top_no_count' && !results.hasMajority);
}

/**
 * The disclosure option highlighted on the tellers' review: the one a teller
 * last picked, or a default until anyone has. Officer default = announce who
 * was elected when there is a majority, otherwise most votes with counts;
 * by-election default = with counts.
 *
 * Null when the pick is no longer available, because a body size change removed
 * the majority. Falling back to another option could reveal more than the
 * tellers chose, so one of them has to choose again.
 */
export function selectDisclosure(
  results: CloseVotingResult,
  picked: DisclosureLevel | null | undefined
): DisclosureLevel | null {
  if (picked) return isDisclosureAvailable(results, picked) ? picked : null;
  if (results.electionType === 'officer') {
    return results.hasMajority ? 'top_no_count' : 'top';
  }
  return 'top';
}
