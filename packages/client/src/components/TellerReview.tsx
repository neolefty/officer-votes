import { useState } from 'react';
import { trpc } from '../trpc';
import type { CloseVotingResult, DisclosureLevel, Round } from '@officer-election/shared';
import { createLatestSaver } from '../hooks/latestSaver';
import { isDisclosureAvailable } from '../pages/selectView';
import type { RevoteRequest } from './outstandingRevote';
import { getShareLabel } from './shareLabel';

interface TellerReviewProps {
  round: Round;
  results: CloseVotingResult;
  /** The option highlighted for every teller (from server state); null when a
   *  teller has to choose again. */
  selectedDisclosure: DisclosureLevel | null;
  /** Called after any pick or share attempt settles, so the parent can refetch state. */
  onAction: () => void;
  /** Called when this teller shared a by-election tie, so the parent can open
   *  the start-round dialog pre-filled for the re-vote. */
  onTieRunoff: (request: RevoteRequest) => void;
}

/**
 * What every teller sees while a round is closed but not yet shared: the full
 * tally and the disclosure choice. The highlighted option is shared: when one
 * teller picks, every teller's screen follows. The first teller to press Share
 * decides, and everyone moves on to the shared results together. Mount with
 * `key={round.id}` so state resets per round.
 */
export default function TellerReview({
  round,
  results,
  selectedDisclosure,
  onAction,
  onTieRunoff,
}: TellerReviewProps) {
  const [error, setError] = useState<string | null>(null);
  const utils = trpc.useUtils();

  const { mutateAsync: savePick } = trpc.round.selectDisclosure.useMutation();

  // This teller's newest pick until the server has it. It outranks the election
  // state, so a refetch that was already under way can't move the highlight
  // (and what Share sends) back to an earlier option.
  const [unsavedPick, setUnsavedPick] = useState<DisclosureLevel | null>(null);
  const picked = unsavedPick ?? selectedDisclosure;
  // The majority can disappear while a pick is being saved.
  const highlighted = picked && isDisclosureAvailable(results, picked) ? picked : null;

  // Created once: the component is keyed by round, so `round.id` can't change.
  const [pickDisclosure] = useState(() =>
    createLatestSaver<DisclosureLevel>(async (disclosureLevel) => {
      setError(null);
      try {
        await savePick({ roundId: round.id, disclosureLevel });
        utils.election.get.setData(undefined, (old) =>
          old?.pendingRound?.id === round.id ? { ...old, pendingDisclosure: disclosureLevel } : old
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not save your choice');
      } finally {
        // Settle on whatever the server holds; another teller may have picked since.
        onAction();
      }
    }, setUnsavedPick)
  );

  const handleSelect = (level: DisclosureLevel) => {
    if (level !== highlighted) void pickDisclosure(level);
  };

  const endMutation = trpc.round.end.useMutation({
    onSuccess: () => {
      if (results.electionType === 'by_election' && results.selection.outcome === 'tie') {
        onTieRunoff({
          roundId: round.id,
          names: results.selection.tiedCandidates.map((t) => ({
            id: t.candidateId!,
            name: t.candidateName ?? 'Unknown',
          })),
          vacancyCount: results.selection.seatsContested,
        });
      }
      onAction();
    },
    onError: (err) => {
      setError(err.message);
      // The round may have been cancelled by another teller; pick up the truth.
      onAction();
    },
  });

  return (
    <div className="max-w-md mx-auto">
      <h2 className="text-xl font-semibold mb-1 text-center">Results: {round.office}</h2>
      {round.description && <p className="text-gray-600 text-center">{round.description}</p>}
      <p className="text-sm text-gray-500 text-center mt-1 mb-4">
        Voting has ended. All tellers see this screen; others are waiting for the results to be shared.
      </p>

      <TellerResultsView results={results} />

      {error && (
        <div role="alert" className="bg-red-50 text-red-800 rounded-lg p-3 mb-4 text-sm">
          {error}
        </div>
      )}

      <p className="text-gray-600 mb-1">How would you like to share the results?</p>
      <p className="text-sm text-gray-500 mb-4">
        All tellers see the option chosen here. Any teller can share; once one does, everyone
        sees the results.
      </p>

      <DisclosureOptions
        selectedDisclosure={highlighted}
        results={results}
        onSelect={handleSelect}
      />

      {highlighted === null && (
        <p role="status" className="text-sm text-amber-700 mt-4">
          The option chosen before needs a majority, and this round no longer has one. Please choose
          another option.
        </p>
      )}

      <button
        type="button"
        onClick={() => {
          if (highlighted === null) return;
          setError(null);
          endMutation.mutate({ roundId: round.id, disclosureLevel: highlighted });
        }}
        disabled={endMutation.isPending || highlighted === null}
        className="w-full mt-4 py-3 px-4 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {endMutation.isPending ? 'Sharing...' : getShareLabel(results, highlighted)}
      </button>
    </div>
  );
}

function TellerResultsView({ results }: { results: CloseVotingResult }) {
  if (results.electionType === 'officer') {
    return <OfficerTellerView results={results} />;
  }
  return <ByElectionTellerView results={results} />;
}

function OfficerTellerView({
  results,
}: {
  results: Extract<CloseVotingResult, { electionType: 'officer' }>;
}) {
  const topCount = results.tallies.find((t) => t.candidateId !== null)?.count;
  return (
    <div className="bg-gray-50 rounded-lg p-4 mb-4">
      <p className="text-xs text-gray-500 mb-2">
        Visible to tellers only · {results.totalVotes} vote{results.totalVotes !== 1 ? 's' : ''} cast
        {results.bodySize && ` · ${results.bodySize}-member body`}
      </p>
      <div className="space-y-2">
        {results.tallies.map((t) => {
          // hasMajority means exactly one name has the most votes, so only that name is badged.
          const isMajority =
            results.hasMajority && t.candidateId !== null && t.count === topCount;
          return (
            <div key={t.candidateId || 'abstain'} className="flex items-center justify-between">
              <span className={isMajority ? 'font-medium' : ''}>{t.candidateName || 'Abstain'}</span>
              <span className="flex items-center gap-2">
                <span className="text-gray-600">
                  {t.count} vote{t.count !== 1 ? 's' : ''}
                </span>
                {isMajority && (
                  <span className="text-xs bg-green-100 text-green-700 px-1.5 py-0.5 rounded">
                    Majority
                  </span>
                )}
              </span>
            </div>
          );
        })}
      </div>
      {!results.hasMajority && (
        <p className="text-sm text-amber-600 mt-3">
          No majority reached (needed {results.majorityThreshold})
        </p>
      )}
    </div>
  );
}

function ByElectionTellerView({
  results,
}: {
  results: Extract<CloseVotingResult, { electionType: 'by_election' }>;
}) {
  const winnerIds = new Set<string>();
  if (results.selection.outcome === 'decisive') {
    for (const w of results.selection.winners) {
      if (w.candidateId) winnerIds.add(w.candidateId);
    }
  } else if (results.selection.outcome === 'tie') {
    for (const w of results.selection.decisiveWinners) {
      if (w.candidateId) winnerIds.add(w.candidateId);
    }
  }
  const tiedIds = new Set<string>(
    results.selection.outcome === 'tie'
      ? results.selection.tiedCandidates
          .map((t) => t.candidateId)
          .filter((id): id is string => id !== null)
      : []
  );

  return (
    <div className="bg-gray-50 rounded-lg p-4 mb-4">
      <p className="text-xs text-gray-500 mb-2">
        Visible to tellers only · {results.totalVotes} ballot{results.totalVotes !== 1 ? 's' : ''} cast
        {' · '}
        {results.vacancyCount} vacanc{results.vacancyCount === 1 ? 'y' : 'ies'}
      </p>
      <div className="space-y-2">
        {results.tallies.map((t) => {
          const isWinner = t.candidateId !== null && winnerIds.has(t.candidateId);
          const isTied = t.candidateId !== null && tiedIds.has(t.candidateId);
          return (
            <div key={t.candidateId || 'abstain'} className="flex items-center justify-between">
              <span className={isWinner || isTied ? 'font-medium' : ''}>
                {t.candidateName || 'Abstain'}
              </span>
              <span className="flex items-center gap-2">
                <span className="text-gray-600">
                  {t.count} vote{t.count !== 1 ? 's' : ''}
                </span>
                {isWinner && (
                  <span className="text-xs bg-green-100 text-green-700 px-1.5 py-0.5 rounded">
                    Elected
                  </span>
                )}
                {isTied && (
                  <span className="text-xs bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded">
                    Tied
                  </span>
                )}
              </span>
            </div>
          );
        })}
      </div>
      {results.selection.outcome === 'tie' && (
        <p className="text-sm text-amber-700 mt-3">
          Tie — a re-vote is needed for the remaining{' '}
          {results.selection.seatsContested} vacanc{results.selection.seatsContested === 1 ? 'y' : 'ies'}.
        </p>
      )}
      {results.selection.outcome === 'no_votes' && (
        <p className="text-sm text-gray-600 mt-3">No votes cast.</p>
      )}
    </div>
  );
}

function getByElectionDisclosureCopy(
  selection: Extract<CloseVotingResult, { electionType: 'by_election' }>['selection']
): {
  topLabel: string;
  topNoCountLabel: string;
  topDescription: string;
  topNoCountDescription: string;
} {
  if (selection.outcome === 'decisive') {
    return {
      topLabel: 'Show elected with count',
      topNoCountLabel: 'Show elected only',
      topDescription: 'Reveal who was elected, with counts',
      topNoCountDescription: 'Reveal who was elected, without counts',
    };
  }
  if (selection.outcome === 'tie' && selection.decisiveWinners.length === 0) {
    return {
      topLabel: 'Show those tied with counts',
      topNoCountLabel: 'Show those tied only',
      topDescription: 'Reveal who tied and their vote counts',
      topNoCountDescription: 'Reveal who tied (no vote counts)',
    };
  }
  if (selection.outcome === 'tie') {
    return {
      topLabel: 'Show elected and tied with counts',
      topNoCountLabel: 'Show elected and tied only',
      topDescription: 'Reveal those elected and those tied, with counts',
      topNoCountDescription: 'Reveal those elected and those tied (no vote counts)',
    };
  }
  return {
    topLabel: 'Share outcome',
    topNoCountLabel: 'Share outcome',
    topDescription: 'No votes were cast',
    topNoCountDescription: 'No votes were cast',
  };
}

interface DisclosureCopy {
  topLabel: string;
  topDescription: string;
  topNoCountLabel: string;
  topNoCountDescription: string;
  topNoCountDisabled: boolean;
}

function getDisclosureCopy(results: CloseVotingResult): DisclosureCopy {
  if (results.electionType === 'officer') {
    return {
      topLabel: 'Show those with the most votes, with count',
      topDescription: 'Reveal who received the most votes and how many',
      topNoCountLabel: 'Show who was elected only',
      topNoCountDescription: results.hasMajority
        ? 'Reveal who was elected, without counts'
        : 'Requires majority (not available)',
      topNoCountDisabled: !isDisclosureAvailable(results, 'top_no_count'),
    };
  }
  const byElection = getByElectionDisclosureCopy(results.selection);
  return {
    topLabel: byElection.topLabel,
    topDescription: byElection.topDescription,
    topNoCountLabel: byElection.topNoCountLabel,
    topNoCountDescription: byElection.topNoCountDescription,
    topNoCountDisabled: false,
  };
}

function DisclosureOptions({
  selectedDisclosure,
  results,
  onSelect,
}: {
  selectedDisclosure: DisclosureLevel | null;
  results: CloseVotingResult;
  onSelect: (level: DisclosureLevel) => void;
}) {
  const copy = getDisclosureCopy(results);

  const options: { level: DisclosureLevel; label: string; description: string; disabled?: boolean }[] = [
    {
      level: 'top',
      label: copy.topLabel,
      description: copy.topDescription,
    },
    {
      level: 'top_no_count',
      label: copy.topNoCountLabel,
      description: copy.topNoCountDescription,
      disabled: copy.topNoCountDisabled,
    },
    {
      level: 'all',
      label: 'Show all results',
      description: 'Reveal vote counts for everyone',
    },
    {
      level: 'none',
      label: "Don't disclose",
      description: 'Complete without sharing results',
    },
  ];

  return (
    <div className="space-y-2" role="radiogroup" aria-label="Disclosure options">
      {options.map(({ level, label, description, disabled }) => (
        <button
          key={level}
          type="button"
          onClick={() => !disabled && onSelect(level)}
          disabled={disabled}
          className={`w-full p-3 text-left rounded-lg border-2 transition ${
            selectedDisclosure === level
              ? 'border-blue-500 bg-blue-50'
              : 'border-gray-200 hover:bg-gray-50'
          } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
        >
          <span className="font-medium">{label}</span>
          <p className="text-sm text-gray-500">{description}</p>
        </button>
      ))}
    </div>
  );
}
