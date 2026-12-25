import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';

export const elections = sqliteTable('elections', {
  id: text('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  bodySize: integer('body_size'), // If set, majority is calculated against this, not voter count
  electionType: text('election_type', { enum: ['officer', 'by_election'] }).notNull().default('officer'),
  vacancyCount: integer('vacancy_count'), // null for officer elections; default 1 on by-elections
  // Whether ballots offer an Abstain choice. The column default (true) only
  // covers elections that predate the setting; election.create always writes
  // it explicitly, and new elections default to false there.
  allowAbstain: integer('allow_abstain', { mode: 'boolean' }).notNull().default(true),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
});

export const participants = sqliteTable('participants', {
  id: text('id').primaryKey(),
  electionId: text('election_id').notNull().references(() => elections.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  role: text('role', { enum: ['teller', 'voter'] }).notNull(),
  token: text('token').notNull().unique(),
  // unix ms; null = active. Set by teller disqualify (which also retracts any
  // open-round ballot), cleared by reinstate. See LONG_RUNNING_ELECTIONS_PLAN.md.
  disqualifiedAt: integer('disqualified_at'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

export const rounds = sqliteTable('rounds', {
  id: text('id').primaryKey(),
  electionId: text('election_id').notNull().references(() => elections.id, { onDelete: 'cascade' }),
  office: text('office').notNull(),
  description: text('description'),
  // Denormalized from parent election to avoid a JOIN on the vote hot path.
  electionType: text('election_type', { enum: ['officer', 'by_election'] }).notNull().default('officer'),
  // JSON-encoded string[] of candidate IDs eligible for this round (e.g. runoff). null = full active roster.
  eligibleCandidateIds: text('eligible_candidate_ids'),
  // By-elections: vacancies this round fills (a re-vote fills only those still
  // open). null = the election's vacancyCount (first rounds, pre-column rows).
  vacancyCount: integer('vacancy_count'),
  status: text('status', { enum: ['voting', 'closed', 'revealed', 'cancelled'] }).notNull(),
  disclosureLevel: text('disclosure_level', { enum: ['top', 'top_no_count', 'all', 'none'] }),
  // The option highlighted on the tellers' shared review while the round is
  // `closed`. A tentative choice, shown to tellers only; `disclosureLevel` is
  // what was actually shared. null = nobody has picked yet (client default).
  pendingDisclosureLevel: text('pending_disclosure_level', {
    enum: ['top', 'top_no_count', 'all', 'none'],
  }),
  // unix ms; teller-set soft deadline. Once passed, vote changes/withdrawals
  // lock ("ending soon") but first-time votes stay accepted until closeVoting.
  // NOT a status: locked is derived as closesAt != null && now >= closesAt.
  closesAt: integer('closes_at'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

// Votes: one row per ballot. No link to voter, just roundId + the name(s).
// candidateId is interpreted against the parent round.electionType:
//   officer => participants.id, by_election => candidates.id. No FK by design.
export const votes = sqliteTable('votes', {
  id: text('id').primaryKey(),
  roundId: text('round_id').notNull().references(() => rounds.id, { onDelete: 'cascade' }),
  candidateId: text('candidate_id'), // null = abstain
  // The other names on a ballot that holds several (a by-election round filling
  // several vacancies); null otherwise. Kept on the same row so a vote change is
  // one atomic write and a row count is a ballot count. All of a ballot's ids
  // are stored sorted, so the order they were chosen in is not kept.
  additionalCandidateIds: text('additional_candidate_ids', { mode: 'json' }).$type<string[]>(),
  // Ephemeral voter linkage: written while the round is `voting` so the voter
  // can change/withdraw their own ballot, NULLed at closeVoting. Never appears
  // in any tRPC response or SSE payload. See LONG_RUNNING_ELECTIONS_PLAN.md.
  participantId: text('participant_id'),
});

// Track who has voted (separate from vote content)
export const voteRecords = sqliteTable('vote_records', {
  id: text('id').primaryKey(),
  roundId: text('round_id').notNull().references(() => rounds.id, { onDelete: 'cascade' }),
  participantId: text('participant_id').notNull().references(() => participants.id, { onDelete: 'cascade' }),
  votedAt: integer('voted_at', { mode: 'timestamp' }).notNull(),
});

// By-election candidate roster. Distinct from `participants` because the
// candidate pool for a by-election is the broader community, not the assembly.
export const candidates = sqliteTable('candidates', {
  id: text('id').primaryKey(),
  electionId: text('election_id').notNull().references(() => elections.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  displayOrder: integer('display_order').notNull(),
  removedAt: integer('removed_at'), // unix ms; null = active (soft-delete)
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});
