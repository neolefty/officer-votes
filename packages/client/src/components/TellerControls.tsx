import { useEffect, useState } from 'react';
import { trpc } from '../trpc';
import type { ElectionState } from '@officer-election/shared';
import StartRoundModal from './StartRoundModal';
import EndRoundModal from './EndRoundModal';
import ConfirmDialog from './ConfirmDialog';

interface TellerControlsProps {
  state: ElectionState;
  onAction: () => void;
}

interface RunoffPrefill {
  candidateNames: string[];
  candidateIds: string[];
  vacancyCount: number;
}

export default function TellerControls({ state, onAction }: TellerControlsProps) {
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

  const currentRoundId = state.currentRound?.id ?? null;
  const confirmingCancel = cancellingRoundId !== null && cancellingRoundId === currentRoundId;

  // Drop the dialog once its round is no longer the open one.
  useEffect(() => {
    if (cancellingRoundId !== null && cancellingRoundId !== currentRoundId) {
      setCancellingRoundId(null);
    }
  }, [cancellingRoundId, currentRoundId]);

  const handleCancel = () => {
    if (cancellingRoundId === null) return;
    cancelMutation.mutate({ roundId: cancellingRoundId });
    setCancellingRoundId(null);
  };

  const handleTieRunoff = (tied: { id: string; name: string }[], seatsContested: number) => {
    setRunoffPrefill({
      candidateIds: tied.map((t) => t.id),
      candidateNames: tied.map((t) => t.name),
      vacancyCount: seatsContested,
    });
    setShowStartModal(true);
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
                onClick={() => setCancellingRoundId(currentRoundId)}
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

      {showEndModal && (
        <EndRoundModal
          state={state}
          onClose={() => setShowEndModal(false)}
          onSuccess={onAction}
          onTieRunoff={handleTieRunoff}
        />
      )}
    </>
  );
}
