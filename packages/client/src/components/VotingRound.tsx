import { useState } from 'react';
import { trpc } from '../trpc';
import { getNamesPerBallot, getRoundVacancyCount } from '@officer-election/shared';
import type { ElectionState, Round } from '@officer-election/shared';
import { getCandidateOptions, toggleName } from './candidateOptions';
import { formatNames, formatVacancies } from './formatVacancies';

interface VotingRoundProps {
  state: ElectionState;
  round: Round;
  onVoted: () => void;
  // 'change' re-points an already-cast ballot via round.changeVote; default
  // 'vote' casts a first ballot. onCancel, when provided, offers a way back to
  // the waiting view without altering the ballot.
  mode?: 'vote' | 'change';
  onCancel?: () => void;
}

export default function VotingRound({
  state,
  round,
  onVoted,
  mode = 'vote',
  onCancel,
}: VotingRoundProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const [isAbstain, setIsAbstain] = useState(false);
  const isChange = mode === 'change';

  const voteMutation = trpc.round.vote.useMutation({
    onSuccess: () => onVoted(),
  });
  const changeMutation = trpc.round.changeVote.useMutation({
    onSuccess: () => onVoted(),
  });
  const activeMutation = isChange ? changeMutation : voteMutation;

  const options = getCandidateOptions(state, round);
  const isByElection = state.election.electionType === 'by_election';
  const isRunoff =
    isByElection && round.eligibleCandidateIds && round.eligibleCandidateIds.length > 0;

  const vacancyCount = isByElection
    ? getRoundVacancyCount(round.vacancyCount, state.election.vacancyCount)
    : 1;

  const namesPerBallot = getNamesPerBallot(vacancyCount, options.length);
  // A teller can remove a name while it is chosen here; it then leaves the ballot.
  const chosen = options.filter((o) => selected.includes(o.id));
  const chosenIds = chosen.map((o) => o.id);
  const isFull = chosen.length >= namesPerBallot;
  const isComplete = isAbstain || chosen.length === namesPerBallot;

  const handleVote = () => {
    if (!isComplete) return;
    activeMutation.mutate(
      isAbstain
        ? { roundId: round.id, candidateId: null }
        : { roundId: round.id, candidateIds: chosenIds }
    );
  };

  const handleSelect = (id: string) => {
    setSelected(toggleName(chosenIds, id, namesPerBallot));
    setIsAbstain(false);
  };

  const handleAbstain = () => {
    setIsAbstain(true);
    setSelected([]);
  };

  const selectedName = isAbstain ? 'Abstain' : chosen.map((o) => o.name).join(', ');

  const heading = isByElection ? round.office : `Vote for ${round.office}`;

  return (
    <div role="form" aria-labelledby="vote-heading">
      <div className="text-center mb-6">
        <h2 id="vote-heading" className="text-xl font-semibold mb-1">
          {heading}
        </h2>
        {round.description && (
          <p className="text-gray-600" id="vote-description">
            {round.description}
          </p>
        )}
        {vacancyCount > 1 && (
          <p className="text-gray-600">
            Filling {formatVacancies(vacancyCount)}. Choose {formatNames(namesPerBallot)}.
          </p>
        )}
        {isRunoff && (
          <p className="text-sm text-amber-700 bg-amber-50 rounded-lg px-3 py-2 mt-3 inline-block">
            Re-vote — choose among the names listed
          </p>
        )}
        {isChange && (
          <p className="text-sm text-blue-700 bg-blue-50 rounded-lg px-3 py-2 mt-3 inline-block">
            Changing your vote — your previous {namesPerBallot > 1 ? 'choices' : 'choice'} will be replaced
          </p>
        )}
      </div>

      <fieldset className="space-y-2 mb-6">
        <legend className="sr-only">
          {namesPerBallot > 1 ? `Select ${formatNames(namesPerBallot)}` : 'Select a name'}
        </legend>
        {options.length === 0 && (
          <p className="text-sm text-gray-500 italic p-3">
            No names listed yet. Ask a teller to add them.
          </p>
        )}
        {options.map((o) => {
          const isChosen = chosenIds.includes(o.id);
          // With one name per ballot, another choice replaces the first instead.
          const isBlocked = namesPerBallot > 1 && isFull && !isChosen;
          return (
            <button
              key={o.id}
              type="button"
              onClick={() => handleSelect(o.id)}
              aria-pressed={isChosen}
              disabled={isBlocked}
              className={`w-full p-4 text-left rounded-lg border-2 transition disabled:opacity-50 disabled:cursor-not-allowed ${
                isChosen
                  ? 'border-blue-500 bg-blue-50'
                  : 'border-gray-200 enabled:hover:border-gray-300'
              }`}
            >
              <span className="font-medium">{o.name}</span>
              {o.badge && (
                <span className="ml-2 text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded">
                  {o.badge}
                </span>
              )}
            </button>
          );
        })}

        {state.election.allowAbstain && (
          <button
            type="button"
            onClick={handleAbstain}
            aria-pressed={isAbstain}
            className={`w-full p-4 text-left rounded-lg border-2 transition ${
              isAbstain
                ? 'border-gray-500 bg-gray-50'
                : 'border-gray-200 hover:border-gray-300'
            }`}
          >
            <span className="text-gray-600">Abstain</span>
          </button>
        )}
      </fieldset>

      {namesPerBallot > 1 && !isAbstain && (
        <p role="status" className="text-sm text-gray-600 text-center mb-3">
          {chosen.length} of {namesPerBallot} names chosen
          {isFull && ' — to change one, tap it to take it off'}
        </p>
      )}

      <button
        type="submit"
        onClick={handleVote}
        disabled={activeMutation.isPending || !isComplete}
        aria-describedby={selectedName ? 'vote-selection' : undefined}
        className="w-full py-3 px-4 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {activeMutation.isPending
          ? 'Submitting...'
          : isChange
            ? 'Update Vote'
            : 'Submit Vote'}
      </button>

      {onCancel && (
        <button
          type="button"
          onClick={onCancel}
          disabled={activeMutation.isPending}
          className="w-full mt-3 py-2 px-4 text-gray-600 rounded-lg font-medium hover:bg-gray-100 transition disabled:opacity-50"
        >
          Cancel
        </button>
      )}

      {selectedName && (
        <p id="vote-selection" className="sr-only">
          You have selected {selectedName}
        </p>
      )}

      {activeMutation.error && (
        <p role="alert" className="text-red-600 text-sm mt-2">
          {activeMutation.error.message}
        </p>
      )}
    </div>
  );
}
