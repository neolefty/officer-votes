import { TRPCError } from '@trpc/server';
import { nanoid } from 'nanoid';
import type { z } from 'zod';
import { eq, and, isNull, inArray, sql } from 'drizzle-orm';
import { router, authedProcedure, tellerProcedure } from '../trpc.js';
import { db, schema } from '../db/index.js';
import {
  StartRoundSchema,
  VoteSchema,
  ChangeVoteSchema,
  RetractVoteSchema,
  EndRoundSchema,
  SelectDisclosureSchema,
  CancelRoundSchema,
  CloseVotingSchema,
  SetRoundClosesAtSchema,
  getNamesPerBallot,
  getRoundVacancyCount,
} from '@officer-election/shared';
import type { CloseVotingResult } from '@officer-election/shared';
import { sseManager } from '../sse.js';
import { getElectionState, getCloseVotingResult, countVotes, getOfficerMajority } from '../utils.js';

// Validate that candidateId is a legal choice for this round. Pool depends on
// round.electionType: by_election => candidates roster (+ per-round eligibility),
// officer => the election's participants. Throws on an invalid choice.
async function validateCandidate(
  round: typeof schema.rounds.$inferSelect,
  candidateId: string,
  electionId: string
): Promise<void> {
  if (round.electionType === 'by_election') {
    const candidate = await db.query.candidates.findFirst({
      where: and(
        eq(schema.candidates.id, candidateId),
        eq(schema.candidates.electionId, electionId)
      ),
    });
    if (!candidate || candidate.removedAt !== null) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'This person is no longer eligible' });
    }
    if (round.eligibleCandidateIds) {
      const eligible = JSON.parse(round.eligibleCandidateIds) as string[];
      if (!eligible.includes(candidateId)) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'This person is not eligible in this round',
        });
      }
    }
  } else {
    const candidate = await db.query.participants.findFirst({
      where: and(
        eq(schema.participants.id, candidateId),
        eq(schema.participants.electionId, electionId)
      ),
    });
    if (!candidate || candidate.disqualifiedAt !== null) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'Invalid selection' });
    }
  }
}

// Turn a submitted ballot into the columns it is stored in, or throw if it is
// not valid for this round. Every ballot holds exactly one name for each vacancy
// the round fills (see getNamesPerBallot), or is an abstention.
async function resolveBallot(
  round: typeof schema.rounds.$inferSelect,
  election: typeof schema.elections.$inferSelect,
  input: z.infer<typeof VoteSchema>
): Promise<{ candidateId: string | null; additionalCandidateIds: string[] | null }> {
  if (!('candidateIds' in input) && input.candidateId === null) {
    requireAbstainAllowed(election);
    return { candidateId: null, additionalCandidateIds: null };
  }

  const ids = 'candidateIds' in input ? input.candidateIds : [input.candidateId as string];
  if (new Set(ids).size !== ids.length) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Each name can be chosen only once on a ballot',
    });
  }
  for (const id of ids) {
    await validateCandidate(round, id, election.id);
  }

  const required = await getRequiredNames(round, election);
  if (ids.length !== required) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: `Please choose exactly ${required} ${required === 1 ? 'name' : 'names'}. If the ballot doesn't let you, reload the page.`,
    });
  }

  const [candidateId, ...rest] = [...ids].sort();
  return { candidateId, additionalCandidateIds: rest.length > 0 ? rest : null };
}

async function getRequiredNames(
  round: typeof schema.rounds.$inferSelect,
  election: typeof schema.elections.$inferSelect
): Promise<number> {
  if (round.electionType !== 'by_election') return 1;
  const active = await db.query.candidates.findMany({
    where: and(
      eq(schema.candidates.electionId, election.id),
      isNull(schema.candidates.removedAt)
    ),
  });
  const eligible = round.eligibleCandidateIds
    ? new Set(JSON.parse(round.eligibleCandidateIds) as string[])
    : null;
  const listed = active.filter((c) => !eligible || eligible.has(c.id));
  return getNamesPerBallot(
    getRoundVacancyCount(round.vacancyCount, election.vacancyCount),
    listed.length
  );
}

// "Ending soon" soft lock: once a teller-set closing time passes, vote
// changes/withdrawals are rejected but first-time votes stay accepted until
// closeVoting. Derived from the server clock at mutation time — not a round
// status — so there is no extra state transition to audit.
function requireNotLocked(round: { closesAt: number | null }): void {
  if (round.closesAt !== null && Date.now() >= round.closesAt) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Voting is closing soon — vote changes are locked',
    });
  }
}

// A ballot without a name is an abstention, which the election must have
// opted into. A voter who prefers not to choose simply doesn't cast a ballot.
function requireAbstainAllowed(election: { allowAbstain: boolean }): void {
  if (!election.allowAbstain) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Abstaining is not offered in this election — please choose a name',
    });
  }
}

// Disqualified voters may not cast, change, or retract a ballot. Re-reads the
// participant row rather than trusting ctx (which was loaded at request start)
// so a just-landed disqualification is seen — this is the loser-of-the-race
// resolver for DQ vs vote: disqualifyVoter sets disqualifiedAt before deleting
// the ballot, so a racing mutation is either rejected here or its ballot is
// swept up by the delete.
async function requireNotDisqualified(participantId: string): Promise<void> {
  const participant = await db.query.participants.findFirst({
    where: eq(schema.participants.id, participantId),
  });
  if (!participant || participant.disqualifiedAt !== null) {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: 'This entry has been set aside. Please speak with a teller.',
    });
  }
}

// Recompute participation from voteRecords and broadcast vote_status to all
// clients. Counts adjust automatically for change (no-op count), withdraw, and
// disqualification (count drops; disqualified participants leave the
// denominator). Returns the fresh counts for the caller. Exported for
// election.disqualifyVoter, which retracts a ballot mid-round.
export async function broadcastVoteStatus(
  electionId: string,
  roundId: string
): Promise<{ votedCount: number; totalParticipants: number }> {
  const voteRecords = await db.query.voteRecords.findMany({
    where: eq(schema.voteRecords.roundId, roundId),
  });
  const participants = await db.query.participants.findMany({
    where: eq(schema.participants.electionId, electionId),
  });
  const active = participants.filter((p) => p.disqualifiedAt === null);

  const votedCount = voteRecords.length;
  const totalParticipants = active.length;

  sseManager.broadcast(electionId, 'vote_status', {
    roundId,
    votedCount,
    totalParticipants,
    voterStatus: active.map((p) => ({
      participantId: p.id,
      hasVoted: voteRecords.some((r) => r.participantId === p.id),
    })),
  });

  return { votedCount, totalParticipants };
}

// Insert a first-cast ballot only if the round is still open, the voter is not
// disqualified, and they have no ballot in it yet, as one atomic statement. A
// plain insert can interleave with closeVoting: the status guard reads
// 'voting', close flips status and nulls the linkage, then the insert lands —
// stranding a participant_id on a closed round and violating the anonymity
// invariant. The same shape covers a vote racing disqualifyVoter, whose ballot
// sweep would otherwise miss an insert landing just after it. SQLite serializes
// writers, so this either lands before close/DQ (and is nulled or swept with
// the rest) or sees the new state and no-ops. The no-ballot-yet check is what
// holds each voter to one ballot: calls in a single batched request run
// concurrently, so all of them can pass round.vote's own "already voted" check.
// Returns whether the ballot landed.
export async function insertVoteIfRoundOpen(vote: {
  id: string;
  roundId: string;
  candidateId: string | null;
  additionalCandidateIds: string[] | null;
  participantId: string;
}): Promise<boolean> {
  const additional = vote.additionalCandidateIds
    ? JSON.stringify(vote.additionalCandidateIds)
    : null;
  const result = await db.run(sql`
    INSERT INTO votes (id, round_id, candidate_id, additional_candidate_ids, participant_id)
    SELECT ${vote.id}, ${vote.roundId}, ${vote.candidateId}, ${additional}, ${vote.participantId}
    WHERE EXISTS (SELECT 1 FROM rounds WHERE id = ${vote.roundId} AND status = 'voting')
      AND EXISTS (SELECT 1 FROM participants WHERE id = ${vote.participantId} AND disqualified_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM votes WHERE round_id = ${vote.roundId} AND participant_id = ${vote.participantId})
  `);
  // rows-affected is `.changes` on better-sqlite3 but `.rowsAffected` on libsql
  const affected = result as { changes?: number; rowsAffected?: number };
  return (affected.changes ?? affected.rowsAffected ?? 0) > 0;
}

export const roundRouter = router({
  start: tellerProcedure
    .input(StartRoundSchema)
    .mutation(async ({ input, ctx }) => {
      // Check no active round
      const activeRound = await db.query.rounds.findFirst({
        where: and(
          eq(schema.rounds.electionId, ctx.election.id),
          eq(schema.rounds.status, 'voting')
        ),
      });

      if (activeRound) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'A voting round is already in progress',
        });
      }

      const electionType = ctx.election.electionType;

      let eligibleCandidateIds: string[] | null = null;
      if (input.eligibleCandidateIds && input.eligibleCandidateIds.length > 0) {
        if (electionType !== 'by_election') {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'eligibleCandidateIds is only valid for by-elections',
          });
        }
        const activeCandidates = await db.query.candidates.findMany({
          where: and(
            eq(schema.candidates.electionId, ctx.election.id),
            isNull(schema.candidates.removedAt),
            inArray(schema.candidates.id, input.eligibleCandidateIds)
          ),
        });
        if (activeCandidates.length !== input.eligibleCandidateIds.length) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'One or more names are not on the active list',
          });
        }
        eligibleCandidateIds = input.eligibleCandidateIds;
      }

      if (input.vacancyCount !== undefined && electionType !== 'by_election') {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'A vacancy count is only valid for by-elections',
        });
      }
      // A re-vote fills only the vacancies still open, so with several vacancies
      // the election's total is the wrong default (e.g. from a page loaded
      // before re-votes carried a count). With one vacancy there is no ambiguity.
      if (
        eligibleCandidateIds &&
        input.vacancyCount === undefined &&
        (ctx.election.vacancyCount ?? 1) > 1
      ) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message:
            'This re-vote is missing the number of vacancies to fill. Please reload the page and try again.',
        });
      }
      const vacancyCount = input.vacancyCount ?? null;

      const roundId = nanoid();
      const now = new Date();

      await db.insert(schema.rounds).values({
        id: roundId,
        electionId: ctx.election.id,
        office: input.office,
        description: input.description || null,
        electionType,
        eligibleCandidateIds: eligibleCandidateIds ? JSON.stringify(eligibleCandidateIds) : null,
        vacancyCount,
        status: 'voting',
        createdAt: now,
      });

      const round = {
        id: roundId,
        office: input.office,
        description: input.description || null,
        electionType,
        eligibleCandidateIds,
        vacancyCount,
        status: 'voting' as const,
        disclosureLevel: null,
        closesAt: null,
        createdAt: now.toISOString(),
      };

      sseManager.broadcast(ctx.election.id, 'round_started', round);

      return round;
    }),

  vote: authedProcedure
    .input(VoteSchema)
    .mutation(async ({ input, ctx }) => {
      const round = await db.query.rounds.findFirst({
        where: and(
          eq(schema.rounds.id, input.roundId),
          eq(schema.rounds.electionId, ctx.election.id),
          eq(schema.rounds.status, 'voting')
        ),
      });

      if (!round) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Round not found or not accepting votes',
        });
      }

      await requireNotDisqualified(ctx.participant.id);

      // Check if already voted
      const existingRecord = await db.query.voteRecords.findFirst({
        where: and(
          eq(schema.voteRecords.roundId, input.roundId),
          eq(schema.voteRecords.participantId, ctx.participant.id)
        ),
      });

      if (existingRecord) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'You have already voted in this round',
        });
      }

      const ballot = await resolveBallot(round, ctx.election, input);

      const now = new Date();

      // Insert vote with the ephemeral voter linkage so the voter can later
      // change/withdraw it. participantId is nulled at closeVoting and is never
      // included in any response or broadcast payload. Conditional on the round
      // still being open so a vote racing closeVoting can't strand a linked
      // ballot on a closed round.
      const inserted = await insertVoteIfRoundOpen({
        id: nanoid(),
        roundId: input.roundId,
        ...ballot,
        participantId: ctx.participant.id,
      });

      if (!inserted) {
        const existingVote = await db.query.votes.findFirst({
          where: and(
            eq(schema.votes.roundId, input.roundId),
            eq(schema.votes.participantId, ctx.participant.id)
          ),
        });
        if (existingVote) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'You have already voted in this round',
          });
        }
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'Voting just closed — your vote was not recorded',
        });
      }

      // Record that this participant voted
      await db.insert(schema.voteRecords).values({
        id: nanoid(),
        roundId: input.roundId,
        participantId: ctx.participant.id,
        votedAt: now,
      });

      // Broadcast updated participation.
      const { votedCount, totalParticipants } = await broadcastVoteStatus(
        ctx.election.id,
        input.roundId
      );

      // Teller nudge only: everyone currently on the roll has voted. Not an
      // auto-close — rolls grow over time and voters can now withdraw.
      if (votedCount === totalParticipants) {
        sseManager.broadcast(ctx.election.id, 'all_voted', { roundId: input.roundId });
      }

      return { success: true };
    }),

  changeVote: authedProcedure
    .input(ChangeVoteSchema)
    .mutation(async ({ input, ctx }) => {
      const round = await db.query.rounds.findFirst({
        where: and(
          eq(schema.rounds.id, input.roundId),
          eq(schema.rounds.electionId, ctx.election.id),
          eq(schema.rounds.status, 'voting')
        ),
      });

      if (!round) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Round not found or no longer accepting changes',
        });
      }

      requireNotLocked(round);
      await requireNotDisqualified(ctx.participant.id);

      // Must have an existing ballot in this round to change it.
      const existingRecord = await db.query.voteRecords.findFirst({
        where: and(
          eq(schema.voteRecords.roundId, input.roundId),
          eq(schema.voteRecords.participantId, ctx.participant.id)
        ),
      });

      if (!existingRecord) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'You have not voted in this round yet',
        });
      }

      const ballot = await resolveBallot(round, ctx.election, input);

      // Re-point this voter's ballot via the ephemeral linkage.
      await db
        .update(schema.votes)
        .set(ballot)
        .where(
          and(
            eq(schema.votes.roundId, input.roundId),
            eq(schema.votes.participantId, ctx.participant.id)
          )
        );

      await db
        .update(schema.voteRecords)
        .set({ votedAt: new Date() })
        .where(eq(schema.voteRecords.id, existingRecord.id));

      // Count is unchanged, but broadcast so the tally view stays fresh.
      await broadcastVoteStatus(ctx.election.id, input.roundId);

      return { success: true };
    }),

  retractVote: authedProcedure
    .input(RetractVoteSchema)
    .mutation(async ({ input, ctx }) => {
      const round = await db.query.rounds.findFirst({
        where: and(
          eq(schema.rounds.id, input.roundId),
          eq(schema.rounds.electionId, ctx.election.id),
          eq(schema.rounds.status, 'voting')
        ),
      });

      if (!round) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Round not found or no longer accepting changes',
        });
      }

      requireNotLocked(round);
      await requireNotDisqualified(ctx.participant.id);

      const existingRecord = await db.query.voteRecords.findFirst({
        where: and(
          eq(schema.voteRecords.roundId, input.roundId),
          eq(schema.voteRecords.participantId, ctx.participant.id)
        ),
      });

      if (!existingRecord) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'You have not voted in this round yet',
        });
      }

      // Delete the ballot (via the ephemeral linkage) and the participation
      // record, returning the voter to the not-voted state.
      await db
        .delete(schema.votes)
        .where(
          and(
            eq(schema.votes.roundId, input.roundId),
            eq(schema.votes.participantId, ctx.participant.id)
          )
        );

      await db.delete(schema.voteRecords).where(eq(schema.voteRecords.id, existingRecord.id));

      await broadcastVoteStatus(ctx.election.id, input.roundId);

      return { success: true };
    }),

  // Set, extend, or clear (null) the round's soft closing time on the fly.
  // "Lock now" = closesAt set to the current server time. The deadline never
  // closes voting by itself — the teller still clicks Close — it only locks
  // changes/withdrawals once passed (see requireNotLocked).
  setClosesAt: tellerProcedure
    .input(SetRoundClosesAtSchema)
    .mutation(async ({ input, ctx }) => {
      const round = await db.query.rounds.findFirst({
        where: and(
          eq(schema.rounds.id, input.roundId),
          eq(schema.rounds.electionId, ctx.election.id),
          eq(schema.rounds.status, 'voting')
        ),
      });

      if (!round) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Round not found or not in voting status' });
      }

      await db
        .update(schema.rounds)
        .set({ closesAt: input.closesAt })
        .where(eq(schema.rounds.id, input.roundId));

      sseManager.broadcast(ctx.election.id, 'round_updated', {
        roundId: input.roundId,
        closesAt: input.closesAt,
      });

      return { success: true };
    }),

  closeVoting: tellerProcedure
    .input(CloseVotingSchema)
    .mutation(async ({ input, ctx }): Promise<CloseVotingResult> => {
      const round = await db.query.rounds.findFirst({
        where: and(
          eq(schema.rounds.id, input.roundId),
          eq(schema.rounds.electionId, ctx.election.id),
          eq(schema.rounds.status, 'voting')
        ),
      });

      if (!round) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Round not found or not in voting status' });
      }

      // Close, then sever the ephemeral voter linkage (anonymize-on-finalization:
      // for any non-`voting` status, no vote row carries a participant_id).
      // Two sequential writes rather than one transaction: the dev (better-sqlite3,
      // sync) and prod (libsql, async) drivers have incompatible transaction
      // callback models, and the rest of this codebase is non-transactional.
      // Status flips first so change/retract (which require 'voting') stop being
      // accepted before the link is cleared.
      await db
        .update(schema.rounds)
        .set({ status: 'closed' })
        .where(eq(schema.rounds.id, input.roundId));
      await db
        .update(schema.votes)
        .set({ participantId: null })
        .where(eq(schema.votes.roundId, input.roundId));

      // Broadcast that voting is closed (but not results: those go only to
      // tellers, via the return value here and `pendingResult` in election state)
      sseManager.broadcast(ctx.election.id, 'voting_closed', {
        roundId: input.roundId,
      });

      return getCloseVotingResult(round, ctx.election);
    }),

  // A teller highlighted a disclosure option on the shared review. Nothing is
  // shared yet; this only keeps every teller's screen on the same option. Last
  // pick stands. The broadcast names the round only, never the level: it goes
  // to voters too, and tellers read the level from their own election state.
  selectDisclosure: tellerProcedure
    .input(SelectDisclosureSchema)
    .mutation(async ({ input, ctx }) => {
      const updated = await db
        .update(schema.rounds)
        .set({ pendingDisclosureLevel: input.disclosureLevel })
        .where(
          and(
            eq(schema.rounds.id, input.roundId),
            eq(schema.rounds.electionId, ctx.election.id),
            eq(schema.rounds.status, 'closed')
          )
        )
        .returning();

      if (updated.length === 0) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Round not found or not awaiting sharing' });
      }

      sseManager.broadcast(ctx.election.id, 'disclosure_selected', { roundId: input.roundId });

      return { success: true };
    }),

  end: tellerProcedure
    .input(EndRoundSchema)
    .mutation(async ({ input, ctx }) => {
      const round = await db.query.rounds.findFirst({
        where: and(
          eq(schema.rounds.id, input.roundId),
          eq(schema.rounds.electionId, ctx.election.id)
        ),
      });

      // Every teller can share from the review screen; the first one decides.
      // A later press is a no-op rather than an error.
      if (round?.status === 'revealed') {
        return { success: true };
      }

      if (!round || round.status !== 'closed') {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Round not found or voting not closed yet' });
      }

      // Officer-only: top_no_count requires a majority winner. By-elections have no majority concept.
      if (round.electionType === 'officer' && input.disclosureLevel === 'top_no_count') {
        const votes = await db.query.votes.findMany({
          where: eq(schema.votes.roundId, input.roundId),
        });

        const { hasMajority, majorityBase } = getOfficerMajority(
          countVotes(votes),
          ctx.election.bodySize
        );

        if (!hasMajority) {
          const baseDesc = ctx.election.bodySize
            ? `${ctx.election.bodySize}-member body`
            : `${votes.length} votes cast`;
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: `"Show who was elected only" needs a majority (more than ${Math.floor(majorityBase / 2)} of ${baseDesc}). Please choose another disclosure option.`,
          });
        }
      }

      const updated = await db
        .update(schema.rounds)
        .set({
          status: 'revealed',
          disclosureLevel: input.disclosureLevel,
        })
        // Conditional on `closed` so a concurrent share by another teller
        // can't overwrite the disclosure level already revealed.
        .where(and(eq(schema.rounds.id, input.roundId), eq(schema.rounds.status, 'closed')));
      // rows-affected is `.changes` on better-sqlite3 but `.rowsAffected` on libsql
      const affected = updated as { changes?: number; rowsAffected?: number };

      // Lost a race: another teller shared (their level stands, so don't
      // broadcast this one) or cancelled the round meanwhile.
      if ((affected.changes ?? affected.rowsAffected ?? 0) === 0) {
        const now = await db.query.rounds.findFirst({ where: eq(schema.rounds.id, input.roundId) });
        if (now?.status === 'revealed') return { success: true };
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Round not found or voting not closed yet' });
      }

      // Broadcast to all participants
      const state = await getElectionState(ctx.election, ctx.participant);
      sseManager.broadcast(ctx.election.id, 'round_ended', {
        round: { ...state.currentRound, status: 'revealed', disclosureLevel: input.disclosureLevel },
        result: state.result,
      });

      return { success: true };
    }),

  cancel: tellerProcedure
    .input(CancelRoundSchema)
    .mutation(async ({ input, ctx }) => {
      // Can cancel rounds in either 'voting' or 'closed' status
      const round = await db.query.rounds.findFirst({
        where: and(
          eq(schema.rounds.id, input.roundId),
          eq(schema.rounds.electionId, ctx.election.id)
        ),
      });

      if (!round || (round.status !== 'voting' && round.status !== 'closed')) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Round not found or already completed' });
      }

      // Conditional on the status still being in progress, so a share by
      // another teller that lands first isn't overwritten and its votes deleted.
      const cancelled = await db
        .update(schema.rounds)
        .set({ status: 'cancelled' })
        .where(
          and(
            eq(schema.rounds.id, input.roundId),
            inArray(schema.rounds.status, ['voting', 'closed'])
          )
        );
      const cancelledRows = cancelled as { changes?: number; rowsAffected?: number };
      if ((cancelledRows.changes ?? cancelledRows.rowsAffected ?? 0) === 0) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Round not found or already completed' });
      }

      // Delete votes for this round
      await db.delete(schema.votes).where(eq(schema.votes.roundId, input.roundId));
      await db.delete(schema.voteRecords).where(eq(schema.voteRecords.roundId, input.roundId));

      sseManager.broadcast(ctx.election.id, 'round_cancelled', { roundId: input.roundId });

      return { success: true };
    }),
});
