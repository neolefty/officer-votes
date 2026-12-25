import { useEffect, useState } from 'react';
import { trpc } from '../trpc';
import type { ElectionState } from '@officer-election/shared';
import StartRoundModal from './StartRoundModal';
import EndRoundModal from './EndRoundModal';
import ConfirmDialog from './ConfirmDialog';
import { getOutstandingRevote } from './outstandingRevote';
import type { RevoteRequest } from './outstandingRevote';

interface TellerControlsProps {
  state: ElectionState;
  onAction: () => void;
  /** Those tied in a by-election round this teller just shared; opens the
   *  start-round dialog pre-filled for the re-vote. */
  runoffRequest: RevoteRequest | null;
  onRunoffHandled: () => void;
  /** The last by-election tie this teller shared, kept so an undisclosed one
   *  can still be re-voted. */
  sharedTie: RevoteRequest | null;
}

export default function TellerControls({
  state,
  onAction,
  runoffRequest,
  onRunoffHandled,
  sharedTie,
}: TellerControlsProps) {
  const [showStartModal, setShowStartModal] = useState(false);
  const [showEndModal, setShowEndModal] = useState(false);
  // The round the Cancel dialog was opened for, captured at open time so a confirm
  // can never land on a different round (e.g. one another teller closed or started).
  const [cancellingRoundId, setCancellingRoundId] = useState<string | null>(null);
  const [runoffPrefill, setRunoffPrefill] = useState<RevoteRequest | null>(null);
  const outstandingRevote = getOutstandingRevote(state, sharedTie);

  const [cancelError, setCancelError] = useState<string | null>(null);
  const cancelMutation = trpc.round.cancel.useMutation({
    onSuccess: () => {
      setCancelError(null);
      onAction();
    },
    onError: (err) => setCancelError(err.message),
  });

  // The round in progress: open for voting, or closed and awaiting disclosure.
  // Either can be cancelled.
  const currentRoundId = state.currentRound?.id ?? null;
  const activeRoundId = currentRoundId ?? state.pendingRound?.id ?? null;
  const confirmingCancel = cancellingRoundId !== null && cancellingRoundId === activeRoundId;

  // Drop the dialog once its round is no longer the one in progress.
  useEffect(() => {
    if (cancellingRoundId !== null && cancellingRoundId !== activeRoundId) {
      setCancellingRoundId(null);
    }
  }, [cancellingRoundId, activeRoundId]);

  // Another teller closed (or cancelled) the round while this teller had the
  // End Round confirmation open: nothing left to confirm. Likewise, once a
  // round is open there is nothing to start, and a start dialog left open could
  // later start a re-vote that has already been settled.
  useEffect(() => {
    if (currentRoundId === null) setShowEndModal(false);
    else setShowStartModal(false);
  }, [currentRoundId]);

  useEffect(() => {
    if (!runoffRequest) return;
    setRunoffPrefill(runoffRequest);
    setShowStartModal(true);
    onRunoffHandled();
  }, [runoffRequest, onRunoffHandled]);

  const handleCancel = () => {
    if (cancellingRoundId === null) return;
    cancelMutation.mutate({ roundId: cancellingRoundId });
    setCancellingRoundId(null);
  };

  const openStartModal = (revote: RevoteRequest | null) => {
    setRunoffPrefill(revote);
    setShowStartModal(true);
  };

  return (
    <>
      <nav
        className="fixed bottom-0 left-0 right-0 bg-white border-t shadow-lg"
        aria-label="Teller controls"
      >
        {cancelError && (
          <div
            role="alert"
            className="max-w-2xl mx-auto px-4 pt-3 text-sm text-red-800 flex items-start gap-3"
          >
            <span className="flex-1">{cancelError}</span>
            <button
              type="button"
              onClick={() => setCancelError(null)}
              className="font-medium hover:text-red-900"
              aria-label="Dismiss"
            >
              ×
            </button>
          </div>
        )}
        <div className="max-w-2xl mx-auto px-4 py-3 flex gap-3">
          {state.currentRound ? (
            <>
              <button
                type="button"
                onClick={() => setCancellingRoundId(activeRoundId)}
                disabled={cancelMutation.isPending}
                className="flex-1 py-3 px-4 bg-gray-200 text-gray-800 rounded-lg font-medium hover:bg-gray-300 transition disabled:opacity-50"
              >
                Cancel Round
              </button>
              <button
                type="button"
                onClick={() => setShowEndModal(true)}
                className="flex-1 py-3 px-4 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition"
              >
                End Round
              </button>
            </>
          ) : state.pendingRound ? (
            <button
              type="button"
              onClick={() => setCancellingRoundId(activeRoundId)}
              disabled={cancelMutation.isPending}
              className="flex-1 py-3 px-4 bg-gray-200 text-gray-800 rounded-lg font-medium hover:bg-gray-300 transition disabled:opacity-50"
            >
              Cancel Round
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => openStartModal(null)}
                className={`flex-1 py-3 px-4 rounded-lg font-medium transition ${
                  outstandingRevote
                    ? 'bg-gray-200 text-gray-800 hover:bg-gray-300'
                    : 'bg-blue-600 text-white hover:bg-blue-700'
                }`}
              >
                Start New Round
              </button>
              {outstandingRevote && (
                <button
                  type="button"
                  onClick={() => openStartModal(outstandingRevote)}
                  className="flex-1 py-3 px-4 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition"
                >
                  Start Re-vote
                </button>
              )}
            </>
          )}
        </div>
      </nav>

      {confirmingCancel && (
        <ConfirmDialog
          title="Cancel this round?"
          confirmLabel="Cancel Round"
          cancelLabel="Keep Round"
          onCancel={() => setCancellingRoundId(null)}
          onConfirm={handleCancel}
        >
          All votes will be discarded.
        </ConfirmDialog>
      )}

      {showStartModal && (
        <StartRoundModal
          election={state.election}
          runoff={runoffPrefill ?? undefined}
          revoteStillNeeded={outstandingRevote !== null}
          onClose={() => {
            setShowStartModal(false);
            setRunoffPrefill(null);
          }}
          onSuccess={onAction}
        />
      )}

      {showEndModal && state.currentRound && (
        <EndRoundModal
          state={state}
          onClose={() => setShowEndModal(false)}
          onSuccess={onAction}
        />
      )}
    </>
  );
}
