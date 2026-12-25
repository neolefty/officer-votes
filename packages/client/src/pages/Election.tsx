import { useState, useCallback, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { trpc, getToken, setToken, clearToken } from '../trpc';
import { useSSE } from '../hooks/useSSE';
import type { ElectionState, Round } from '@officer-election/shared';
import JoinForm from '../components/JoinForm';
import Lobby from '../components/Lobby';
import InviteQrScreen from '../components/InviteQrScreen';
import VotingRound from '../components/VotingRound';
import RoundResults from '../components/RoundResults';
import TellerControls from '../components/TellerControls';
import TellerReview from '../components/TellerReview';
import type { RevoteRequest } from '../components/outstandingRevote';
import ElectionLog from '../components/ElectionLog';
import ClosingTimeBanner from '../components/ClosingTimeBanner';
import { useClosingTime } from '../hooks/useClosingTime';
import { selectView } from './selectView';

export default function Election() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [showLog, setShowLog] = useState(false);
  const [showLobby, setShowLobby] = useState(false);
  const [changing, setChanging] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const qrOpenerRef = useRef<HTMLElement | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const [runoffRequest, setRunoffRequest] = useState<RevoteRequest | null>(null);
  // Kept after the dialog opens: under `none` this page alone knows of the tie.
  const [sharedTie, setSharedTie] = useState<RevoteRequest | null>(null);
  const handleTieRunoff = useCallback((request: RevoteRequest) => {
    setRunoffRequest(request);
    setSharedTie(request);
  }, []);
  const clearRunoffRequest = useCallback(() => setRunoffRequest(null), []);

  const hasToken = !!getToken();

  const { data: state, refetch, isLoading, error } = trpc.election.get.useQuery(undefined, {
    enabled: hasToken && !!code,
    refetchInterval: false,
  });

  const handleSSEEvent = useCallback(() => {
    refetch();
  }, [refetch]);

  useSSE(hasToken ? code : undefined, handleSSEEvent);

  const closing = useClosingTime(state, state?.currentRound);

  // Close overlay views when a new round starts
  useEffect(() => {
    if (state?.currentRound) {
      setShowLobby(false);
      setShowLog(false);
      setChanging(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally only react to id changes
  }, [state?.currentRound?.id]);

  // Bring every teller to the shared review when voting closes, even if they
  // were on the Participants or Log tab.
  useEffect(() => {
    if (state?.pendingRound && state.isTeller) {
      setShowLobby(false);
      setShowLog(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally only react to id changes
  }, [state?.pendingRound?.id]);

  // If the lock lands while a voter is mid-change, bounce back to the waiting
  // view (the server would reject the change anyway).
  useEffect(() => {
    if (closing.isLocked) {
      setChanging(false);
    }
  }, [closing.isLocked]);

  const view = state ? selectView(state, { showLog, showLobby, changing, qrOpen }) : null;

  // Forget the QR page once it has given way, so it doesn't reopen on its own
  // when the round ends.
  const qrGaveWay = qrOpen && view !== null && !view.showInviteQr;
  useEffect(() => {
    if (qrGaveWay) setQrOpen(false);
  }, [qrGaveWay]);

  // Back to the button that opened the QR page, or to the current view if a
  // round has since replaced the lobby.
  const restoreFocusAfterQr = useCallback(() => {
    const opener = qrOpenerRef.current;
    const target = opener?.isConnected ? opener : mainRef.current;
    target?.focus({ preventScroll: true });
  }, []);

  const handleJoined = (token: string) => {
    setToken(code!, token);
    refetch();
  };

  if (!code) {
    navigate('/');
    return null;
  }

  if (!hasToken) {
    return <JoinForm code={code} onJoined={handleJoined} />;
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-lg text-gray-600">Loading...</div>
      </div>
    );
  }

  if (error) {
    // Token might be invalid
    if (error.data?.code === 'UNAUTHORIZED') {
      clearToken(code);
      return <JoinForm code={code} onJoined={handleJoined} />;
    }
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-lg text-red-600">{error.message}</div>
      </div>
    );
  }

  if (!state || !view) {
    return null;
  }

  const { me, main } = view;

  // While the QR page is up, nothing underneath may take focus, clicks or keys.
  // (Spread because React 18's types don't know `inert`.)
  const inertUnderQr = view.showInviteQr ? { inert: '' } : {};

  return (
    <>
    <div className="min-h-screen pb-20" {...inertUnderQr}>
      <header className="bg-white shadow-sm sticky top-0 z-10">
        <div className="max-w-2xl mx-auto px-4 py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <div className="min-w-0 text-center sm:text-left">
            <h1 className="font-semibold text-lg truncate">{state.election.name}</h1>
            {me && (
              <p className="text-sm text-gray-500 truncate">
                Joined as <span className="font-medium text-gray-700">{me.name}</span>
              </p>
            )}
          </div>
          <div className="flex gap-2 sm:shrink-0">
            <button
              onClick={() => {
                setShowLobby(false);
                setShowLog(false);
              }}
              className={`flex-1 sm:flex-none px-3 py-2.5 sm:py-1.5 text-sm rounded-lg transition ${
                !showLobby && !showLog ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 hover:bg-gray-200'
              }`}
            >
              Latest
            </button>
            <button
              onClick={() => {
                setShowLobby(!showLobby);
                setShowLog(false);
              }}
              className={`flex-1 sm:flex-none px-3 py-2.5 sm:py-1.5 text-sm rounded-lg transition ${
                showLobby ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 hover:bg-gray-200'
              }`}
            >
              Participants
            </button>
            <button
              onClick={() => {
                setShowLog(!showLog);
                setShowLobby(false);
              }}
              className={`flex-1 sm:flex-none px-3 py-2.5 sm:py-1.5 text-sm rounded-lg transition ${
                showLog ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 hover:bg-gray-200'
              }`}
            >
              Log
            </button>
          </div>
        </div>
      </header>

      <main ref={mainRef} tabIndex={-1} className="max-w-2xl mx-auto px-4 py-6 outline-none">
        {view.showClosingTimeBanner && state.currentRound && (
          <ClosingTimeBanner
            round={state.currentRound}
            closing={closing}
            isTeller={state.isTeller}
            onAction={() => refetch()}
          />
        )}
        {main.kind === 'log' ? (
          <ElectionLog roundLog={state.roundLog} onClose={() => setShowLog(false)} />
        ) : main.kind === 'participants' || main.kind === 'lobby' ? (
          <Lobby
            state={state}
            isTeller={state.isTeller}
            onAction={() => refetch()}
            onShowQr={(opener) => {
              qrOpenerRef.current = opener;
              setQrOpen(true);
            }}
          />
        ) : main.kind === 'set_aside' ? (
          <DisqualifiedNotice name={main.name} />
        ) : main.kind === 'ballot' ? (
          main.mode === 'change' ? (
            <VotingRound
              state={state}
              round={main.round}
              mode="change"
              onVoted={() => {
                setChanging(false);
                refetch();
              }}
              onCancel={() => setChanging(false)}
            />
          ) : (
            <VotingRound state={state} round={main.round} onVoted={() => refetch()} />
          )
        ) : main.kind === 'waiting' ? (
          <WaitingForResults
            state={state}
            round={main.round}
            isTeller={state.isTeller}
            locked={closing.isLocked}
            onChange={() => setChanging(true)}
            onWithdrawn={() => refetch()}
          />
        ) : main.kind === 'teller_review' ? (
          <TellerReview
            key={main.round.id}
            round={main.round}
            results={main.results}
            selectedDisclosure={main.selectedDisclosure}
            onAction={() => refetch()}
            onTieRunoff={handleTieRunoff}
          />
        ) : main.kind === 'preparing_results' ? (
          <WaitingForDisclosure round={main.round} />
        ) : (
          <RoundResults result={main.result} />
        )}
      </main>

      {view.showTellerControls && (
        <TellerControls
          state={state}
          onAction={() => refetch()}
          runoffRequest={runoffRequest}
          sharedTie={sharedTie}
          onRunoffHandled={clearRunoffRequest}
        />
      )}
    </div>

    {view.showInviteQr && (
      <InviteQrScreen
        electionName={state.election.name}
        code={state.election.code}
        onClose={() => setQrOpen(false)}
        onClosed={restoreFocusAfterQr}
      />
    )}
    </>
  );
}

function DisqualifiedNotice({ name }: { name: string }) {
  return (
    <div className="text-center py-12">
      <div className="bg-gray-50 rounded-xl p-6 max-w-md mx-auto">
        <h2 className="text-lg font-semibold text-gray-800 mb-2">
          You&apos;re not on the voting list right now
        </h2>
        <p className="text-gray-600">
          A teller has set this entry,{' '}
          <span className="font-medium text-gray-800">{name}</span>, aside. That
          may happen if someone joins twice or if the teller doesn&apos;t recognize a name. If you should be
          voting here, please speak with a teller — they can restore you right
          away.
        </p>
      </div>
    </div>
  );
}

function WaitingForResults({
  state,
  round,
  isTeller,
  locked,
  onChange,
  onWithdrawn,
}: {
  state: ElectionState;
  round: Round;
  isTeller: boolean;
  locked: boolean;
  onChange: () => void;
  onWithdrawn: () => void;
}) {
  const [confirmingWithdraw, setConfirmingWithdraw] = useState(false);
  const retractMutation = trpc.round.retractVote.useMutation();

  const handleWithdraw = async () => {
    try {
      await retractMutation.mutateAsync({ roundId: round.id });
      setConfirmingWithdraw(false);
      onWithdrawn();
    } catch (err) {
      console.error('Failed to withdraw vote:', err);
    }
  };

  return (
    <div className="text-center py-12">
      <h2 className="text-xl font-semibold mb-2">Voting: {round.office}</h2>
      {round.description && <p className="text-gray-600 mb-6">{round.description}</p>}

      <div className="bg-blue-50 rounded-xl p-6 mb-6">
        <p className="text-4xl font-bold text-blue-600 mb-2">
          {state.votedCount} / {state.totalParticipants}
        </p>
        <p className="text-gray-600">votes submitted</p>
      </div>

      <p className="text-gray-500">Your vote has been recorded. Waiting for others...</p>

      {locked ? null : (
      <div className="mt-6 max-w-xs mx-auto">
        {confirmingWithdraw ? (
          <div className="bg-red-50 rounded-lg p-4">
            <p className="text-sm text-gray-700 mb-3">
              Withdraw your vote? You&apos;ll return to the voting screen and can vote again.
            </p>
            <div className="flex gap-2">
              <button
                onClick={handleWithdraw}
                disabled={retractMutation.isPending}
                className="flex-1 bg-red-600 text-white py-2 rounded-lg font-medium hover:bg-red-700 transition disabled:opacity-50"
              >
                {retractMutation.isPending ? 'Withdrawing...' : 'Withdraw'}
              </button>
              <button
                onClick={() => setConfirmingWithdraw(false)}
                disabled={retractMutation.isPending}
                className="flex-1 bg-gray-100 text-gray-700 py-2 rounded-lg font-medium hover:bg-gray-200 transition disabled:opacity-50"
              >
                Keep vote
              </button>
            </div>
            {retractMutation.error && (
              <p role="alert" className="text-red-600 text-sm mt-3">
                {retractMutation.error.message}
              </p>
            )}
          </div>
        ) : (
          <div className="flex gap-3 justify-center">
            <button
              onClick={onChange}
              className="px-4 py-2 text-sm font-medium text-blue-700 bg-blue-50 rounded-lg hover:bg-blue-100 transition"
            >
              Change vote
            </button>
            <button
              onClick={() => setConfirmingWithdraw(true)}
              className="px-4 py-2 text-sm font-medium text-gray-600 bg-gray-100 rounded-lg hover:bg-gray-200 transition"
            >
              Withdraw vote
            </button>
          </div>
        )}
      </div>
      )}

      {isTeller && state.voterStatus && (
        <div className="mt-8 text-left">
          <h3 className="font-medium mb-3">Voting Status</h3>
          <div className="space-y-2">
            {state.participants.filter((p) => p.disqualifiedAt === null).map((p) => {
              const status = state.voterStatus?.find((v) => v.participantId === p.id);
              return (
                <div
                  key={p.id}
                  className={`flex items-center justify-between p-3 rounded-lg ${
                    status?.hasVoted ? 'bg-green-50' : 'bg-gray-50'
                  }`}
                >
                  <span>{p.name}</span>
                  <span className={status?.hasVoted ? 'text-green-600' : 'text-gray-400'}>
                    {status?.hasVoted ? '✓ Voted' : 'Waiting'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function WaitingForDisclosure({ round }: { round: Round }) {
  return (
    <div className="text-center py-12">
      <h2 className="text-xl font-semibold mb-2">Results: {round.office}</h2>
      {round.description && <p className="text-gray-600 mb-6">{round.description}</p>}

      <div className="bg-gray-50 rounded-xl p-6">
        <p className="text-gray-600">
          Voting has ended. The results will be shared shortly...
        </p>
      </div>
    </div>
  );
}
