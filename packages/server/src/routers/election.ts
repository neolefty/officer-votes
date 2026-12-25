import { TRPCError } from '@trpc/server';
import { nanoid, customAlphabet } from 'nanoid';
import { eq, and, isNull } from 'drizzle-orm';
import { router, publicProcedure, authedProcedure, tellerProcedure } from '../trpc.js';
import { db, schema } from '../db/index.js';
import {
  CreateElectionSchema,
  JoinElectionSchema,
  PromoteToTellerSchema,
  SetBodySizeSchema,
  DisqualifyVoterSchema,
  ReinstateVoterSchema,
  ELECTION_CODE_LENGTH,
  TOKEN_LENGTH,
  ELECTION_EXPIRY_DAYS,
} from '@officer-election/shared';
import { sseManager } from '../sse.js';
import { getCloseVotingResult, getElectionState } from '../utils.js';
import { maybeCleanupExpired } from '../cleanup.js';
import { broadcastVoteStatus } from './round.js';

const generateCode = customAlphabet('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', ELECTION_CODE_LENGTH);
const generateToken = customAlphabet('abcdefghijklmnopqrstuvwxyz0123456789', TOKEN_LENGTH);

/**
 * Until a teller picks, a review with a majority highlights "who was elected
 * only". If a new body size removes that majority, store the option as the pick,
 * so tellers are asked to choose again instead of the default quietly moving to
 * one that reveals counts.
 */
async function keepHighlightIfMajorityLost(
  election: typeof schema.elections.$inferSelect,
  bodySize: number | null
) {
  const unpicked = await db.query.rounds.findMany({
    where: and(
      eq(schema.rounds.electionId, election.id),
      eq(schema.rounds.electionType, 'officer'),
      eq(schema.rounds.status, 'closed'),
      isNull(schema.rounds.pendingDisclosureLevel)
    ),
  });

  for (const round of unpicked) {
    const before = await getCloseVotingResult(round, election);
    const after = await getCloseVotingResult(round, { ...election, bodySize });
    if (before.electionType !== 'officer' || after.electionType !== 'officer') continue;
    if (!before.hasMajority || after.hasMajority) continue;

    await db
      .update(schema.rounds)
      .set({ pendingDisclosureLevel: 'top_no_count' })
      // Conditional, so a teller's pick made meanwhile stands.
      .where(
        and(
          eq(schema.rounds.id, round.id),
          eq(schema.rounds.status, 'closed'),
          isNull(schema.rounds.pendingDisclosureLevel)
        )
      );
  }
}

export const electionRouter = router({
  create: publicProcedure
    .input(CreateElectionSchema)
    .mutation(async ({ input }) => {
      const id = nanoid();
      const code = generateCode();
      const token = generateToken();
      const now = new Date();
      const expiresAt = new Date(now.getTime() + ELECTION_EXPIRY_DAYS * 24 * 60 * 60 * 1000);

      const electionType = input.electionType;
      const vacancyCount =
        electionType === 'by_election' ? input.vacancyCount ?? 1 : null;

      await db.insert(schema.elections).values({
        id,
        code,
        name: input.name,
        bodySize: input.bodySize ?? null,
        electionType,
        vacancyCount,
        allowAbstain: input.allowAbstain,
        createdAt: now,
        expiresAt,
      });

      // Creator becomes first teller
      const participantId = nanoid();
      await db.insert(schema.participants).values({
        id: participantId,
        electionId: id,
        name: input.tellerName,
        role: 'teller',
        token,
        createdAt: now,
      });

      return { code, token };
    }),

  join: publicProcedure
    .input(JoinElectionSchema)
    .mutation(async ({ input }) => {
      const election = await db.query.elections.findFirst({
        where: eq(schema.elections.code, input.code.toUpperCase()),
      });

      if (!election) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Election not found' });
      }

      if (new Date() > election.expiresAt) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Election has expired' });
      }

      const token = generateToken();
      const participantId = nanoid();
      const now = new Date();

      await db.insert(schema.participants).values({
        id: participantId,
        electionId: election.id,
        name: input.name,
        role: 'voter',
        token,
        createdAt: now,
      });

      // Notify existing participants
      sseManager.broadcast(election.id, 'participant_joined', {
        id: participantId,
        name: input.name,
        role: 'voter',
        joinedAt: now.toISOString(),
      });

      return { token };
    }),

  getPreview: publicProcedure
    .input(JoinElectionSchema.pick({ code: true }))
    .query(async ({ input }) => {
      const election = await db.query.elections.findFirst({
        where: eq(schema.elections.code, input.code.toUpperCase()),
        columns: { name: true, expiresAt: true },
      });

      if (!election || new Date() > election.expiresAt) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Election not found' });
      }

      return { name: election.name };
    }),

  // Rejoin with existing token - just validates and returns state
  rejoin: publicProcedure
    .input(JoinElectionSchema.pick({ code: true }).extend({ token: JoinElectionSchema.shape.name.optional() }))
    .mutation(async ({ input, ctx }) => {
      const token = ctx.req.headers.authorization?.replace('Bearer ', '');
      if (!token) {
        throw new TRPCError({ code: 'UNAUTHORIZED' });
      }

      const participant = await db.query.participants.findFirst({
        where: eq(schema.participants.token, token),
      });

      if (!participant) {
        throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Invalid token' });
      }

      const election = await db.query.elections.findFirst({
        where: eq(schema.elections.id, participant.electionId),
      });

      if (!election || election.code !== input.code.toUpperCase()) {
        throw new TRPCError({ code: 'NOT_FOUND' });
      }

      return { valid: true };
    }),

  get: authedProcedure.query(async ({ ctx }) => {
    // Lazy cleanup of expired elections
    maybeCleanupExpired();
    return getElectionState(ctx.election, ctx.participant);
  }),

  updateName: authedProcedure
    .input(JoinElectionSchema.pick({ name: true }))
    .mutation(async ({ input, ctx }) => {
      await db
        .update(schema.participants)
        .set({ name: input.name })
        .where(eq(schema.participants.id, ctx.participant.id));

      sseManager.broadcast(ctx.election.id, 'participant_updated', {
        id: ctx.participant.id,
        name: input.name,
      });

      return { success: true };
    }),

  promoteToTeller: tellerProcedure
    .input(PromoteToTellerSchema)
    .mutation(async ({ input, ctx }) => {
      const target = await db.query.participants.findFirst({
        where: and(
          eq(schema.participants.id, input.participantId),
          eq(schema.participants.electionId, ctx.election.id)
        ),
      });

      if (!target) {
        throw new TRPCError({ code: 'NOT_FOUND' });
      }

      // Tellers can't be disqualified, so a disqualified row can't become one.
      if (target.disqualifiedAt !== null) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'This participant has been set aside — restore them first',
        });
      }

      await db
        .update(schema.participants)
        .set({ role: 'teller' })
        .where(eq(schema.participants.id, input.participantId));

      sseManager.broadcast(ctx.election.id, 'participant_updated', {
        id: input.participantId,
        role: 'teller',
      });

      return { success: true };
    }),

  stepDownAsTeller: tellerProcedure.mutation(async ({ ctx }) => {
    // Ensure at least one teller remains
    const tellers = await db.query.participants.findMany({
      where: and(
        eq(schema.participants.electionId, ctx.election.id),
        eq(schema.participants.role, 'teller')
      ),
    });

    if (tellers.length <= 1) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Cannot step down: you are the only teller',
      });
    }

    await db
      .update(schema.participants)
      .set({ role: 'voter' })
      .where(eq(schema.participants.id, ctx.participant.id));

    sseManager.broadcast(ctx.election.id, 'participant_updated', {
      id: ctx.participant.id,
      role: 'voter',
    });

    return { success: true };
  }),

  // Mid-round-capable: sets disqualifiedAt FIRST (so a racing vote/changeVote/
  // retractVote is rejected by round.ts's requireNotDisqualified or the atomic
  // insert condition), then sweeps any open-round ballot. A closed round's
  // votes are already anonymized and counted — DQ never alters a closed tally.
  disqualifyVoter: tellerProcedure
    .input(DisqualifyVoterSchema)
    .mutation(async ({ input, ctx }) => {
      const target = await db.query.participants.findFirst({
        where: and(
          eq(schema.participants.id, input.participantId),
          eq(schema.participants.electionId, ctx.election.id)
        ),
      });

      if (!target) {
        throw new TRPCError({ code: 'NOT_FOUND' });
      }
      if (target.id === ctx.participant.id) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'You cannot set yourself aside',
        });
      }
      if (target.role === 'teller') {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'A teller cannot be set aside — they must step down first',
        });
      }

      const disqualifiedAt = target.disqualifiedAt ?? Date.now();
      await db
        .update(schema.participants)
        .set({ disqualifiedAt })
        .where(eq(schema.participants.id, target.id));

      // Retract any ballot in the currently open round via the ephemeral
      // linkage. (Once a round closes, the linkage is nulled and the vote is
      // part of the tally — nothing to retract.)
      const votingRound = await db.query.rounds.findFirst({
        where: and(
          eq(schema.rounds.electionId, ctx.election.id),
          eq(schema.rounds.status, 'voting')
        ),
      });
      if (votingRound) {
        await db
          .delete(schema.votes)
          .where(
            and(
              eq(schema.votes.roundId, votingRound.id),
              eq(schema.votes.participantId, target.id)
            )
          );
        await db
          .delete(schema.voteRecords)
          .where(
            and(
              eq(schema.voteRecords.roundId, votingRound.id),
              eq(schema.voteRecords.participantId, target.id)
            )
          );
        await broadcastVoteStatus(ctx.election.id, votingRound.id);
      }

      sseManager.broadcast(ctx.election.id, 'participant_updated', {
        id: target.id,
        disqualifiedAt,
      });

      return { success: true };
    }),

  // Their ballot and voteRecord were deleted on disqualify, so if the round is
  // still open they can simply vote fresh.
  reinstateVoter: tellerProcedure
    .input(ReinstateVoterSchema)
    .mutation(async ({ input, ctx }) => {
      const target = await db.query.participants.findFirst({
        where: and(
          eq(schema.participants.id, input.participantId),
          eq(schema.participants.electionId, ctx.election.id)
        ),
      });

      if (!target) {
        throw new TRPCError({ code: 'NOT_FOUND' });
      }

      await db
        .update(schema.participants)
        .set({ disqualifiedAt: null })
        .where(eq(schema.participants.id, target.id));

      // Reinstatement changes the participation denominator mid-round.
      const votingRound = await db.query.rounds.findFirst({
        where: and(
          eq(schema.rounds.electionId, ctx.election.id),
          eq(schema.rounds.status, 'voting')
        ),
      });
      if (votingRound) {
        await broadcastVoteStatus(ctx.election.id, votingRound.id);
      }

      sseManager.broadcast(ctx.election.id, 'participant_updated', {
        id: target.id,
        disqualifiedAt: null,
      });

      return { success: true };
    }),

  setBodySize: tellerProcedure
    .input(SetBodySizeSchema)
    .mutation(async ({ input, ctx }) => {
      await keepHighlightIfMajorityLost(ctx.election, input.bodySize);

      await db
        .update(schema.elections)
        .set({ bodySize: input.bodySize })
        .where(eq(schema.elections.id, ctx.election.id));

      sseManager.broadcast(ctx.election.id, 'election_updated', {
        bodySize: input.bodySize,
      });

      return { success: true };
    }),
});
