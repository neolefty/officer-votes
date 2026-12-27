# Officer Election Voting App

Anonymous voting app for Bahá'í-style officer elections, with teller-controlled result
disclosure. pnpm monorepo:

- `packages/shared` — Zod schemas, types, and pure vote-counting logic (built first)
- `packages/server` — Express + tRPC + Drizzle ORM, SSE for real-time updates
- `packages/client` — React + Vite + Tailwind SPA (served by the server in prod)

SQLite in dev and in the current deployment, which runs on Bill's home server and keeps its database
in a Docker volume (`compose.yml`) with no backup job. Setting `TURSO_DATABASE_URL` switches to Turso,
an option if we ever need something more reliable, so keep both drivers working.

## Design principles

- **Tellers are trusted.** Choosing trustworthy tellers happens outside the app. The app is a
  streamlined, flexible tool that is one part of a larger election process; it does not take
  the process over. So don't build teller-proofing safeguards.
- **Voter anonymity stays strict.** Trusting tellers never means exposing how anyone voted
  (see the anonymity invariant below).

## Commands

- `pnpm dev` — client + server in parallel
- `pnpm build` — builds shared → server → client (order matters; shared must build first)
- `pnpm test` / `pnpm test:watch` — Vitest
- `pnpm lint` / `pnpm lint:fix`
- `pnpm db:generate` / `pnpm db:migrate` — Drizzle migrations

## Conventions

- Import shared types/schemas from `@officer-election/shared`; don't redefine them locally.
- Pure vote-counting logic lives in `packages/shared/src/voting.ts` (`countVotes`,
  `buildTallies`, `getOfficerMajority`, `getTopCandidates`, `selectWinners`), unit-tested in
  `voting.test.ts`. Decide officer majority only through `getOfficerMajority`.
- tRPC routers are in `packages/server/src/routers/`. Auth tiers (`src/trpc.ts`):
  `publicProcedure`, `authedProcedure` (any participant), `tellerProcedure` (teller-only).
  Pick the right tier for every procedure.
- Broadcast real-time updates with `sseManager.broadcast(electionId, event, data)` (`src/sse.ts`).
- Migrations are hand-rolled in `packages/server/src/db/migrations.ts` (`runMigrations`:
  additive `ALTER` / `CREATE TABLE IF NOT EXISTS`), not drizzle-kit. Schema changes must update
  it. (`migrate.ts` is only the CLI wrapper that calls it.)

## UI vocabulary

User-facing text (client copy, server error messages, copy proposed in docs) follows the spirit
of Bahá'í elections: people are elected to serve; nobody competes or "wins".

| Use | Instead of |
|---|---|
| elected | winner, won, wins |
| most votes (ahead without a majority) | top vote-getter, leader |
| re-vote | runoff |
| name(s); "Eligible Members" for the by-election list | candidate(s), roster |
| vacancy | seat |
| tied / tie | "vs.", cutoff |
| set aside / restore (a participant entry; neutral colors, never red) | disqualify, reinstate |

Never "race" or "contest". Keep teller, ballot, abstain, round, majority, tie. Code identifiers
(`candidate`, `runoff`, `selectWinners`, `top_no_count`, `eligibleCandidateIds`, `disqualifiedAt`, …) keep their
internal names.

## Data model (`packages/server/src/db/schema.ts`)

- **Election** — 6-char `code`, `name`, optional `bodySize`, `expiresAt`. `electionType` is
  `officer` or `by_election`; by-elections add `vacancyCount`.
- **Participant** — belongs to an election; `role` is `teller` or `voter`; unique auth `token`.
- **Candidate** — a name on a by-election's list of eligible members (distinct from
  participants); soft-deleted via `removedAt`.
- **Round** — one vote, for an office or a vacancy; `status` flows `voting → closed → revealed`
  (or `cancelled`). Carries a `disclosureLevel`, and for re-votes an `eligibleCandidateIds`
  subset.
- **Vote** — one row per ballot, anonymous. A ballot naming several people keeps the rest in
  `additionalCandidateIds`; count through `countVotes`. `candidateId` null = abstain, accepted only when the election's
  `allowAbstain` is set (chosen at creation, off by default; elections that predate the setting
  keep it on).
- **VoteRecord** — tracks *who* voted (not how), for participation display.

## Domain rules

- **Anonymity invariant:** `votes.participantId` is written only while a round is `voting`, so a
  voter can change or retract their ballot. It is **nulled at `closeVoting`** and must never
  appear in any response or SSE payload. Preserve this whenever touching vote/round code.
- **Officer vs by-election:** officer elections draw names from participants and need a
  majority to elect; by-elections use the `candidates` list and elect those with the most votes,
  up to `vacancyCount`, with a re-vote among those tied for the last vacancy.
- **Names per ballot:** exactly one per vacancy the round fills, or every listed name if there
  are fewer (`getNamesPerBallot`); no duplicates. Officer ballots hold one name.
- **Majority** = more than half (> 50%) of the base, where base = `election.bodySize` if set,
  else total votes cast. A tie for the most votes is never a majority.
- **Disclosure levels:** `top` (those with the most votes, with counts), `top_no_count` (those
  elected, without counts — officer rounds require a majority for it; by-elections allow it),
  `all` (full tally), `none`. After `none`, tellers alone are still told of a needed by-election
  re-vote (`undisclosedRevote`: names and vacancies, no counts).
- **Voting flow:** teller starts a round → participants vote/abstain (and may change or retract
  while open) → teller closes → reviews results privately → picks a disclosure level → results
  revealed accordingly.

`ROADMAP.md` lists planned work in rough priority order; add deferred items there, and remove
an item in the PR that ships it. Its design docs live in `*_PLAN.md` / `*_DESIGN.md` at the
repo root (several phases there are planned, not yet shipped); finished ones move to
`docs/archive/`.

`DESIGN_DECISIONS.md` records what we've deliberately chosen not to build, and why. Check it before
proposing a feature; move an item back to the roadmap if someone asks for it.

## Tests in PRs

Test where a regression would damage an election; skip where it would only look wrong.
`pnpm test` and `pnpm lint` must pass before a PR is opened.

- **Required:** changes to vote counting, majority, or `selectWinners` (unit tests in
  `voting.test.ts`); new or changed tRPC procedures (a router test covering the behavior, its
  auth tier, and any state it refuses to act in); anything touching anonymity or disclosure
  (assert what is *absent* from responses and SSE payloads, as `anonymity.test.ts` does).
- **Bug fixes:** include a test that fails without the fix, wherever the layer has a harness.
- **Client:** keep decisions about what someone sees or may do in pure functions (or in
  `packages/shared`) and unit-test them; a `*.test.ts` under `packages/client/src` already runs
  in `pnpm test`. There is no component-test harness (jsdom / Testing Library) yet, so for
  UI-only changes check the flow on the PR preview and say what was checked in the PR
  description.
- **Not needed:** copy, layout, styling, and thin wiring that only passes data through.

## PR previews

Every open non-fork PR gets a live test instance at
`https://officer-votes-pr-<number>.preview.beechersoftware.com` (keyed link in a sticky PR comment),
deployed by a reconciler on the home server within ~3 minutes of a push and torn
down on close. The tooling, shared with other projects, is in
[`neolefty/pr-preview`](https://github.com/neolefty/pr-preview); see its README for architecture and operations.
Previews are keyed on PR number, so branch names need no DNS-related conventions.
For interactive multi-device testing of a change, push a PR and use its preview
link rather than localhost.

**Try it on the preview:** put a section with this heading at the top of every PR description,
written for someone who has forgotten the feature.

- Start with the setup: election type, who's needed (e.g. "2 tellers, 1 voter"), and any state
  to reach first.
- Then give 2–6 checkboxes, each one action and what you should see. Use the button names shown
  on screen.
- Cover what changed, the likeliest thing to break, and anything not yet checked in a browser.
  Skip what the automated tests already prove.
- If nothing is visible, say so in one line, with a quick smoke check if useful.
- Update it when later pushes change the behavior.

## Routine work

Standing permission: do these without asking, then say what you did.

- **Commit, push, open the PR** when a branch's work is finished and build, tests and lint pass.
  Bill tests on the preview.
- **Review each PR once** when it's ready, unless it only changes docs. Have a subagent with fresh
  context run `/code-review`, wait for its findings, check them against the code, and push the
  fixes it's confident about. Report product behavior, wording and design questions to Bill
  instead of changing them. The reviewer doesn't start another review.
- **Keep open PR branches current** by merging the latest `main` in (no rebasing), resolving
  clear conflicts, and rerunning the checks.
- **Push docs-only changes straight to `main`**: roadmap items, plans, agent guidance.
- **Clean up finished worktrees** and their local branches. Finished means the PR is merged, the
  tip is in `origin/main` (commits sometimes land after the merge), nothing is uncommitted, and no
  other session is using it. Report any that fail a check.

Ask first: merging a PR, pushing code straight to `main`, or discarding unmerged work. `main`
deploys to production within minutes, so check that no election is live.

## Review guidelines

- Flag any code path that could leak `votes.participantId` or otherwise tie a ballot to a
  voter as **P0**.
- Flag missing or wrong auth tiers on tRPC procedures (`authedProcedure` vs `tellerProcedure`)
  as **P1**.
- Scrutinize vote-counting, majority, and `selectWinners` math in
  `packages/shared/src/voting.ts`; require test coverage for changes there (**P1**).
- Flag disclosure-level handling that reveals more than the chosen level permits, or that allows
  `top_no_count` on an officer round without a majority (**P1**).
- Flag schema changes not reflected in `migrations.ts` (**P1**).
