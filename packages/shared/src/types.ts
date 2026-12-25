import type { z } from 'zod';
import type {
  ParticipantRole as ParticipantRoleSchema,
  RoundStatus as RoundStatusSchema,
  DisclosureLevel as DisclosureLevelSchema,
  ElectionType as ElectionTypeSchema,
} from './schemas.js';
import type { RevoteNeeded, WinnerSelection } from './voting.js';

// Infer types from Zod schemas
export type ParticipantRole = z.infer<typeof ParticipantRoleSchema>;
export type RoundStatus = z.infer<typeof RoundStatusSchema>;
export type DisclosureLevel = z.infer<typeof DisclosureLevelSchema>;
export type ElectionType = z.infer<typeof ElectionTypeSchema>;

interface ElectionBase {
  id: string;
  code: string;
  name: string;
  bodySize: number | null;
  allowAbstain: boolean; // whether ballots offer an Abstain choice
  createdAt: string;
  expiresAt: string;
}

export type Election =
  | (ElectionBase & {
      electionType: 'officer';
      vacancyCount: null;
    })
  | (ElectionBase & {
      electionType: 'by_election';
      vacancyCount: number;
      candidates: Candidate[];
    });

export interface Participant {
  id: string;
  name: string;
  role: ParticipantRole;
  disqualifiedAt: number | null; // unix ms; null = active
  joinedAt: string;
}

export interface Round {
  id: string;
  office: string;
  description: string | null;
  electionType: ElectionType;
  eligibleCandidateIds: string[] | null;
  // By-elections: vacancies this round fills; null = the election's vacancyCount.
  vacancyCount: number | null;
  status: RoundStatus;
  disclosureLevel: DisclosureLevel | null;
  // unix ms; teller-set soft deadline. Past it, changes lock but first-time
  // votes are still accepted until the teller closes voting.
  closesAt: number | null;
  createdAt: string;
}

export interface Candidate {
  id: string;
  electionId: string;
  name: string;
  displayOrder: number;
  removedAt: number | null;
  createdAt: string;
}

export interface VoteTally {
  candidateId: string | null;
  candidateName: string | null;
  count: number;
}

export interface VoterStatus {
  participantId: string;
  hasVoted: boolean;
}

interface CloseVotingResultBase {
  tallies: VoteTally[];
  // Ballots cast, abstentions included. With several names per ballot, the
  // tallies sum to more than this.
  totalVotes: number;
}

export type CloseVotingResult =
  | (CloseVotingResultBase & {
      electionType: 'officer';
      majorityThreshold: number;
      hasMajority: boolean;
      bodySize: number | null;
    })
  | (CloseVotingResultBase & {
      electionType: 'by_election';
      selection: WinnerSelection;
      vacancyCount: number;
    });

// A revealed result, redacted server-side to the round's disclosure level:
// `all` = full tally; `top` = only the top names (no abstain row), with counts;
// `top_no_count` = the same names with every count zeroed; `none` = no tallies,
// and no outcome (`hasMajority: null` for officer rounds, `selection: null`
// for by-elections).
interface RoundResultBase {
  round: Round;
  tallies: VoteTally[];
  totalVotes: number; // ballots cast, as in CloseVotingResultBase
}

export type RoundResult =
  | (RoundResultBase & {
      electionType: 'officer';
      /** null when the disclosure level is `none` (whether anyone was elected is withheld). */
      hasMajority: boolean | null;
      majorityThreshold: number;
    })
  | (RoundResultBase & {
      electionType: 'by_election';
      /** null when the disclosure level is `none`. */
      selection: WinnerSelection | null;
      vacancyCount: number;
    });

export interface ElectionState {
  election: Election;
  participants: Participant[];
  currentParticipantId: string;
  isTeller: boolean;
  currentRound: Round | null;
  pendingRound: Round | null; // Round where voting closed but results not yet shared
  votedCount: number;
  totalParticipants: number;
  hasVoted: boolean;
  voterStatus?: VoterStatus[];
  // Tellers only: full tally of `pendingRound`, for review before disclosure.
  pendingResult?: CloseVotingResult;
  // Tellers only: the disclosure option currently highlighted on the tellers'
  // shared review of `pendingRound`. null until a teller picks one.
  pendingDisclosure?: DisclosureLevel | null;
  result?: RoundResult;
  // Tellers only: the re-vote still needed when the latest shared round was a
  // by-election round shared as `none`, whose outcome `result` withholds from
  // everyone. Names and vacancies only, no counts.
  undisclosedRevote?: RevoteNeeded & { roundId: string };
  roundLog: RoundLogEntry[];
  // Server clock at response time (unix ms) so clients can run closing-time
  // countdowns without trusting local clock skew.
  serverNow: number;
}

export interface RoundLogEntry {
  round: Round;
  result: RoundResult | null;
}
