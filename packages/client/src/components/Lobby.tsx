import { useEffect, useState } from 'react';
import { trpc } from '../trpc';
import type { ElectionState } from '@officer-election/shared';
import CandidateRoster from './CandidateRoster';
import ConfirmDialog from './ConfirmDialog';
import { QrIcon } from './InviteQrScreen';
import { getCopyUrl, getShareUrl } from './inviteLink';

interface LobbyProps {
  state: ElectionState;
  isTeller: boolean;
  onAction: () => void;
  /** Opens the invite QR page; gets the button pressed, so focus can return to it. */
  onShowQr: (opener: HTMLElement) => void;
}

export default function Lobby({ state, isTeller, onAction, onShowQr }: LobbyProps) {
  const [showToast, setShowToast] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [newName, setNewName] = useState('');
  const [editingBodySize, setEditingBodySize] = useState(false);
  const [bodySize, setBodySize] = useState('');
  const [settingAsideId, setSettingAsideId] = useState<string | null>(null);
  const [confirmingStepDown, setConfirmingStepDown] = useState(false);
  const [promotingId, setPromotingId] = useState<string | null>(null);
  // Last failed participant action (rename, make teller, step down, set aside, restore), shown under the list.
  const [participantError, setParticipantError] = useState<string | null>(null);
  const participantActionHandlers = {
    onSuccess: () => {
      setParticipantError(null);
      onAction();
    },
    onError: (err: { message: string }) => setParticipantError(err.message),
  };
  const shareUrl = getShareUrl(window.location.origin, state.election.code);
  const copyUrl = getCopyUrl(shareUrl, document.cookie);

  const promoteMutation = trpc.election.promoteToTeller.useMutation(participantActionHandlers);

  const stepDownMutation = trpc.election.stepDownAsTeller.useMutation(participantActionHandlers);

  const updateNameMutation = trpc.election.updateName.useMutation({
    onSuccess: () => {
      setEditingName(false);
      setNewName('');
      setParticipantError(null);
      onAction();
    },
    onError: (err) => setParticipantError(`Your name was not saved: ${err.message}`),
  });

  const setBodySizeMutation = trpc.election.setBodySize.useMutation({
    onSuccess: () => {
      setEditingBodySize(false);
      setBodySize('');
      onAction();
    },
  });

  const disqualifyMutation = trpc.election.disqualifyVoter.useMutation(participantActionHandlers);

  const reinstateMutation = trpc.election.reinstateVoter.useMutation(participantActionHandlers);

  // Derived each render, so the dialog stays accurate if they vote (or are set
  // aside by another teller) while it is open.
  const settingAside = state.participants.find(
    (p) => p.id === settingAsideId && p.disqualifiedAt === null
  );
  const settingAsideHasVoted =
    settingAside !== undefined &&
    state.currentRound !== null &&
    (state.voterStatus?.some((v) => v.participantId === settingAside.id && v.hasVoted) ?? false);

  // Forget the target once it's no longer eligible, so a later restore doesn't
  // silently reopen the dialog.
  const settingAsideGone = settingAsideId !== null && settingAside === undefined;
  useEffect(() => {
    if (settingAsideGone) setSettingAsideId(null);
  }, [settingAsideGone]);

  // Same pattern for Make teller: only while I am a teller and they are still a
  // voter who can be promoted.
  const promoting = state.participants.find(
    (p) => isTeller && p.id === promotingId && p.role !== 'teller' && p.disqualifiedAt === null
  );
  const promotingGone = promotingId !== null && promoting === undefined;
  useEffect(() => {
    if (promotingGone) setPromotingId(null);
  }, [promotingGone]);

  const tellerCount = state.participants.filter((p) => p.role === 'teller').length;
  const canStepDown = isTeller && tellerCount > 1;

  // Forget the step-down request once I can't step down, so the dialog doesn't
  // reopen on its own when another teller is added later.
  useEffect(() => {
    if (!canStepDown) setConfirmingStepDown(false);
  }, [canStepDown]);

  const copyLink = async () => {
    await navigator.clipboard.writeText(copyUrl);
    setShowToast(true);
    setTimeout(() => setShowToast(false), 2000);
  };

  return (
    <div>
      <div className="text-center mb-8">
        <h2 className="text-xl font-semibold mb-2">Waiting Room</h2>
        <p className="text-gray-600">
          {state.currentRound
            ? 'A voting round is in progress'
            : 'Waiting for the teller to start a voting round'}
        </p>
      </div>

      <div className="bg-gray-50 rounded-xl p-4 mb-6">
        <div className="flex items-center justify-between mb-2">
          <h3 className="font-medium">Invite Link</h3>
          <div className="flex items-center gap-2 sm:gap-4">
            <button
              onClick={(e) => onShowQr(e.currentTarget)}
              className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:text-blue-800 py-2 px-3 sm:py-0 sm:px-0 bg-blue-50 sm:bg-transparent rounded-lg sm:rounded-none hover:bg-blue-100 sm:hover:bg-transparent"
            >
              <QrIcon />
              QR code
            </button>
            <button
              onClick={copyLink}
              className="text-sm text-blue-600 hover:text-blue-800 py-2 px-3 sm:py-0 sm:px-0 bg-blue-50 sm:bg-transparent rounded-lg sm:rounded-none hover:bg-blue-100 sm:hover:bg-transparent"
            >
              Copy
            </button>
          </div>
        </div>
        <p className="text-sm text-gray-600 break-all">{shareUrl}</p>
      </div>

      <div>
        <h3 className="font-medium mb-3">
          Participants ({state.participants.length})
        </h3>
        <div className="space-y-2">
          {state.participants.map((p) => {
            const isMe = p.id === state.currentParticipantId;
            const isTellerRole = p.role === 'teller';
            const isDisqualified = p.disqualifiedAt !== null;
            const hasActions = isMe || (isTeller && !isTellerRole);

            return (
              <div
                key={p.id}
                className={`p-3 bg-white rounded-lg border ${
                  hasActions ? 'flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between' : 'flex items-center justify-between'
                }`}
              >
                <div className="flex items-center gap-2">
                  {isMe && editingName ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (newName.trim()) {
                          updateNameMutation.mutate({ name: newName.trim() });
                        }
                      }}
                      className="flex items-center gap-2 flex-wrap"
                    >
                      <input
                        type="text"
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        placeholder={p.name}
                        autoFocus
                        className="px-2 py-1 border rounded text-sm w-32"
                      />
                      <button
                        type="submit"
                        disabled={updateNameMutation.isPending || !newName.trim()}
                        className="text-xs text-blue-600 hover:text-blue-800 disabled:opacity-50 py-2 px-3 sm:py-0 sm:px-0 bg-blue-50 sm:bg-transparent rounded-lg sm:rounded-none hover:bg-blue-100 sm:hover:bg-transparent"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingName(false);
                          setNewName('');
                        }}
                        className="text-xs text-gray-500 hover:text-gray-700 py-2 px-3 sm:py-0 sm:px-0 bg-gray-100 sm:bg-transparent rounded-lg sm:rounded-none hover:bg-gray-200 sm:hover:bg-transparent"
                      >
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <>
                      <span className={isDisqualified ? 'text-gray-400' : ''}>
                        {p.name}
                      </span>
                      {isMe && <span className="text-sm text-gray-500">(Me)</span>}
                      {isTellerRole && <span className="text-sm text-gray-500">(Teller)</span>}
                      {isDisqualified && (
                        <span className="text-xs bg-gray-100 text-gray-500 px-2 py-0.5 rounded">
                          Set aside
                        </span>
                      )}
                    </>
                  )}
                </div>

                {/* Actions row - stacks below name on mobile */}
                {hasActions && !editingName && (
                  <div className="flex items-center gap-2 flex-wrap">
                    {isMe && (
                      <button
                        onClick={() => {
                          setEditingName(true);
                          setNewName(p.name);
                        }}
                        className="text-xs text-blue-600 hover:text-blue-800 py-2 px-3 sm:py-0 sm:px-0 bg-blue-50 sm:bg-transparent rounded-lg sm:rounded-none hover:bg-blue-100 sm:hover:bg-transparent"
                      >
                        Rename
                      </button>
                    )}
                    {isMe && isTellerRole && canStepDown && (
                      <button
                        onClick={() => setConfirmingStepDown(true)}
                        disabled={stepDownMutation.isPending}
                        className="text-xs text-gray-500 hover:text-gray-700 disabled:opacity-50 py-2 px-3 sm:py-0 sm:px-0 bg-gray-100 sm:bg-transparent rounded-lg sm:rounded-none hover:bg-gray-200 sm:hover:bg-transparent"
                      >
                        Step down as teller
                      </button>
                    )}
                    {!isTellerRole && isTeller && !isDisqualified && (
                      <button
                        onClick={() => setPromotingId(p.id)}
                        disabled={promoteMutation.isPending}
                        className="text-xs text-blue-600 hover:text-blue-800 disabled:opacity-50 py-2 px-3 sm:py-0 sm:px-0 bg-blue-50 sm:bg-transparent rounded-lg sm:rounded-none hover:bg-blue-100 sm:hover:bg-transparent"
                      >
                        Make teller
                      </button>
                    )}
                    {!isTellerRole && isTeller && !isMe && (
                      isDisqualified ? (
                        <button
                          onClick={() => reinstateMutation.mutate({ participantId: p.id })}
                          disabled={reinstateMutation.isPending}
                          className="text-xs text-blue-600 hover:text-blue-800 disabled:opacity-50 py-2 px-3 sm:py-0 sm:px-0 bg-blue-50 sm:bg-transparent rounded-lg sm:rounded-none hover:bg-blue-100 sm:hover:bg-transparent"
                        >
                          Restore
                        </button>
                      ) : (
                        <button
                          onClick={() => setSettingAsideId(p.id)}
                          disabled={disqualifyMutation.isPending}
                          className="text-xs text-gray-500 hover:text-gray-700 disabled:opacity-50 py-2 px-3 sm:py-0 sm:px-0 bg-gray-100 sm:bg-transparent rounded-lg sm:rounded-none hover:bg-gray-200 sm:hover:bg-transparent"
                        >
                          Set aside
                        </button>
                      )
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {participantError && (
          <div role="alert" className="bg-red-50 text-red-800 rounded-lg p-3 mt-3 text-sm flex items-start gap-3">
            <span className="flex-1">{participantError}</span>
            <button
              type="button"
              onClick={() => setParticipantError(null)}
              className="text-red-800 hover:text-red-900 font-medium"
              aria-label="Dismiss"
            >
              ×
            </button>
          </div>
        )}
      </div>

      {state.election.electionType === 'by_election' && (
        <CandidateRoster
          candidates={state.election.candidates}
          isTeller={isTeller}
          votingActive={state.currentRound !== null}
          onAction={onAction}
        />
      )}

      {isTeller && state.election.electionType === 'officer' && (
        <div className="bg-gray-50 rounded-xl p-4 mt-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="font-medium">Number of Members</h3>
              <p className="text-sm text-gray-500">
                {state.election.bodySize
                  ? `${state.election.bodySize} members (majority = ${Math.floor(state.election.bodySize / 2) + 1})`
                  : 'Not set (majority based on votes cast)'}
              </p>
              <p className="text-xs text-gray-500 mt-1">
                Changing this recounts every round in this election, including rounds already
                announced.
              </p>
            </div>
            {editingBodySize ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const size = bodySize.trim() === '' ? null : parseInt(bodySize, 10);
                  if (size === null || (size >= 1 && size <= 100)) {
                    setBodySizeMutation.mutate({ bodySize: size });
                  }
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="number"
                  value={bodySize}
                  onChange={(e) => setBodySize(e.target.value)}
                  placeholder="e.g., 9"
                  min="1"
                  max="100"
                  autoFocus
                  className="px-2 py-1 border rounded text-sm w-20"
                />
                <button
                  type="submit"
                  disabled={setBodySizeMutation.isPending}
                  className="text-xs text-blue-600 hover:text-blue-800 disabled:opacity-50 py-2 px-3 sm:py-0 sm:px-0 bg-blue-50 sm:bg-transparent rounded-lg sm:rounded-none hover:bg-blue-100 sm:hover:bg-transparent"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingBodySize(false);
                    setBodySize('');
                    // Only clear a shown error: resetting a save in flight would hide its failure.
                    if (setBodySizeMutation.isError) setBodySizeMutation.reset();
                  }}
                  className="text-xs text-gray-500 hover:text-gray-700 py-2 px-3 sm:py-0 sm:px-0 bg-gray-100 sm:bg-transparent rounded-lg sm:rounded-none hover:bg-gray-200 sm:hover:bg-transparent"
                >
                  Cancel
                </button>
              </form>
            ) : (
              <button
                onClick={() => {
                  setEditingBodySize(true);
                  setBodySize(state.election.bodySize?.toString() || '');
                  if (setBodySizeMutation.isError) setBodySizeMutation.reset();
                }}
                className="text-sm text-blue-600 hover:text-blue-800 py-2 px-3 sm:py-0 sm:px-0 bg-blue-50 sm:bg-transparent rounded-lg sm:rounded-none hover:bg-blue-100 sm:hover:bg-transparent"
              >
                {state.election.bodySize ? 'Edit' : 'Set'}
              </button>
            )}
          </div>
          {setBodySizeMutation.isError && (
            <div role="alert" className="bg-red-50 text-red-800 rounded-lg p-3 mt-3 text-sm">
              Number of Members was not saved: {setBodySizeMutation.error.message}
            </div>
          )}
        </div>
      )}

      {settingAside && (
        <ConfirmDialog
          title={`Set ${settingAside.name} aside?`}
          confirmLabel="Set aside"
          onCancel={() => setSettingAsideId(null)}
          onConfirm={() => {
            disqualifyMutation.mutate({ participantId: settingAside.id });
            setSettingAsideId(null);
          }}
        >
          {settingAsideHasVoted
            ? 'Their ballot in this round will be withdrawn. If restored, they can vote again.'
            : 'They won\u2019t take part in voting until restored. You can restore them at any time.'}
        </ConfirmDialog>
      )}

      {promoting && (
        <ConfirmDialog
          title={`Make ${promoting.name} a teller?`}
          confirmLabel="Make teller"
          onCancel={() => setPromotingId(null)}
          onConfirm={() => {
            promoteMutation.mutate({ participantId: promoting.id });
            setPromotingId(null);
          }}
        >
          They&rsquo;ll be able to run rounds, see who has voted, and set aside or restore
          participants. Afterward, only they can undo this, by stepping down.
        </ConfirmDialog>
      )}

      {/* Gated on canStepDown so the dialog closes at once if I become the only teller. */}
      {confirmingStepDown && canStepDown && (
        <ConfirmDialog
          title="Step down as teller?"
          confirmLabel="Step down"
          onCancel={() => setConfirmingStepDown(false)}
          onConfirm={() => {
            stepDownMutation.mutate();
            setConfirmingStepDown(false);
          }}
        >
          You&rsquo;ll stay in the election as a voter. Another teller can make you a teller again
          if needed.
        </ConfirmDialog>
      )}

      {showToast && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 bg-gray-800 text-white px-4 py-2 rounded-lg shadow-lg">
          Link copied!
        </div>
      )}
    </div>
  );
}
