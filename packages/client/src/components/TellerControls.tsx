import { useEffect, useState } from 'react';
import { trpc } from '../trpc';
import type { ElectionState } from '@officer-election/shared';
import StartRoundModal from './StartRoundModal';
import EndRoundModal from './EndRoundModal';
import ConfirmDialog from './ConfirmDialog';
import type { RunoffRequest } from './TellerReview';

interface TellerControlsProps {
  state: ElectionState;
  onAction: () => void;
  /** Those tied in a by-election round this teller just shared; opens the
   *  start-round dialog pre-filled for the re-vote. */
  runoffRequest: RunoffRequest | null;
  onRunoffHandled: () => void;
}

interface RunoffPrefill {
  candidateNames: string[];
  candidateIds: string[];
  vacancyCount: number;
}

export default function TellerControls({
  state,
  onAction,
  runoffRequest,
  onRunoffHandled,
}: TellerControlsProps) {
  const [showStartModal, setShowStartModal] = useState(false);
  const [showEndModal, setShowEndModal] = useState(false);
  // The round the Cancel dialog was opened for, captured at open time so a confirm
  // can never land on a different round (e.g. one another teller closed or started).
  const [cancellingRoundId, setCancellingRoundId] = useState<string | null>(null);
  const [runoffPrefill, setRunoffPrefill] = useState<RunoffPrefill | null>(null);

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
  // End Round confirmation open: nothing left to confirm.
  useEffect(() => {
    if (currentRoundId === null) setShowEndModal(false);
  }, [currentRoundId]);

  useEffect(() => {
    if (!runoffRequest) return;
    setRunoffPrefill({
      candidateIds: runoffRequest.tied.map((t) => t.id),
      candidateNames: runoffRequest.tied.map((t) => t.name),
      vacancyCount: runoffRequest.vacancyCount,
    });
    setShowStartModal(true);
    onRunoffHandled();
  }, [runoffRequest, onRunoffHandled]);

  const handleCancel = () => {
    if (cancellingRoundId === null) return;
    cancelMutation.mutate({ roundId: cancellingRoundId });
    setCancellingRoundId(null);
  };

  const handleStartFresh = () => {
    setRunoffPrefill(null);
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
            <button
              type="button"
              onClick={handleStartFresh}
              className="flex-1 py-3 px-4 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition"
            >
              Start New Round
            </button>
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
          electionType={state.election.electionType}
          runoff={runoffPrefill ?? undefined}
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
