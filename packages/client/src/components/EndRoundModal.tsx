import { useState, useEffect, useRef } from 'react';
import { trpc } from '../trpc';
import type { ElectionState } from '@officer-election/shared';

interface EndRoundModalProps {
  state: ElectionState;
  onClose: () => void;
  onSuccess: () => void;
}

/**
 * Confirms closing the open round. Once voting is closed, every teller reviews
 * the tally and shares results from the TellerReview screen.
 */
export default function EndRoundModal({ state, onClose, onSuccess }: EndRoundModalProps) {
  const [error, setError] = useState<string | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  const closeVotingMutation = trpc.round.closeVoting.useMutation({
    onSuccess: () => {
      onSuccess();
      onClose();
    },
    onError: (err) => {
      setError(err.message);
      // Another teller may have closed or cancelled the round first.
      onSuccess();
    },
  });

  useEffect(() => {
    modalRef.current?.focus();
  }, []);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [onClose]);

  const handleCloseVoting = () => {
    if (!state.currentRound) return;
    closeVotingMutation.mutate({ roundId: state.currentRound.id });
  };

  const notVoted = state.voterStatus?.filter((v) => !v.hasVoted) || [];
  const notVotedNames = notVoted
    .map((v) => state.participants.find((p) => p.id === v.participantId)?.name)
    .filter((name): name is string => Boolean(name));

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="end-modal-title"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className="bg-white rounded-xl p-6 w-full max-w-md outline-none"
      >
        <h3 id="end-modal-title" className="text-lg font-semibold mb-2">
          End Voting Round
        </h3>

        <p className="text-gray-600 mb-4">
          This will close voting. No one will be able to vote after this point.
        </p>

        {notVotedNames.length > 0 && (
          <div role="alert" className="bg-yellow-50 text-yellow-800 rounded-lg p-3 mb-4 text-sm">
            <p className="font-medium">Not everyone has voted yet:</p>
            <p>{notVotedNames.join(', ')}</p>
          </div>
        )}

        {error && (
          <div role="alert" className="bg-red-50 text-red-800 rounded-lg p-3 mb-4 text-sm">
            {error}
          </div>
        )}

        <div className="flex gap-3 mt-6">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 px-4 bg-gray-200 text-gray-800 rounded-lg font-medium hover:bg-gray-300 transition"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleCloseVoting}
            disabled={closeVotingMutation.isPending}
            className="flex-1 py-3 px-4 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition disabled:opacity-50"
          >
            <span>{closeVotingMutation.isPending ? 'Closing...' : 'End Voting'}</span>
            <span className="block text-xs font-normal opacity-80">Next: choose what to share</span>
          </button>
        </div>
      </div>
    </div>
  );
}
