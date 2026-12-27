# Roadmap

What to work on, roughly in order. One line or two per item; the detail lives in the linked
design docs.

**Keeping it current:** add an item when you defer something, and remove it in the PR that
ships it (git history is the record of what's done). When a design doc is fully shipped, move
it to `docs/archive/`. When you stop partway, record the status and next step in the item's design
doc (or here, if it has none) and commit it, rather than leaving a separate handoff note. Work already in review is listed under
[open pull requests](https://github.com/neolefty/officer-votes/pulls), not here. Things we've chosen not
to build are in [DESIGN_DECISIONS.md](DESIGN_DECISIONS.md).

## Now

- **End Election (Phase 4).** Tellers can end an election, leaving a read-only summary, and
  reopen it if needed. Settle the open decisions first.
  [Plan](LONG_RUNNING_ELECTIONS_PLAN.md#phase-4--explicit-end-election)
- **30-day deletion.** Elections are deleted 30 days after creation, however active they are.
  Decide what should extend that; needed before End Election ships.
  [Plan](LONG_RUNNING_ELECTIONS_PLAN.md#settle-before-building)
- **Catch up after reconnecting.** A phone that sleeps while a round starts or ends reconnects but
  doesn't refetch, so it stays on the old screen until the next event or a reload. Refetch on every
  connect. Also, one failed refetch replaces the whole screen, ballot included, with an error; keep
  the last good state. `packages/client/src/hooks/useSSE.ts`, `pages/Election.tsx`.

## Next

- **Learn from OBS.** Go through the many features of the US National Spiritual Assembly's Online
  Balloting System and decide which suit this app. OBS is the preferred system and this app is a
  backup. Leave out its tie to a national login database: here tellers vet voters, on purpose, which
  keeps the app decentralized and scalable. At most, tellers might choose to require some form of
  sign-in for a particular election, and decide when and how.
- **Deploys that notice live elections.** `scripts/deploy.sh` restarts the app within minutes of a
  merge to `main`, even mid-round. Have it wait while an election is active (say, a round is open or
  there was recent activity), with an override for urgent fixes.
- **Basic backups for the home server.** Nothing on calcite is backed up, including this app's
  database. Start simple: a nightly copy to another machine, probably `pyrite`, the old ThinkPad.
  Copy SQLite with its backup command, not `cp`, which can miss recent writes. A copy made while a
  round is open links voters to their ballots, so skip open rounds or strip `votes.participantId`,
  and don't keep copies long past the app's own 30-day deletion. Try a restore once.
- **Offsite backups.** `pyrite` is in the same house as calcite, so a fire, flood or theft could take
  both. After the basic backups work, also send anything irreplaceable to the S3 archive bucket
  described in the home repo's `aws/README.md`. That bucket keeps old versions, so leave this app's
  database out unless its copies are set to expire.
- **Architecture review.** Decide which structural changes to make before more is built on the
  current shape: overlapping requests, the two database drivers, migrations, real-time events. Settle
  the overlapping-requests question before building End Election.
  [Findings and questions](ARCHITECTURE_REVIEW_PLAN.md)
- **Declutter the screens.** Useful features have piled up one at a time, and the screens are
  getting crowded. Step back and design them as a whole: for each screen and role (teller,
  voter), decide what matters at that moment and what can move, collapse or go. That includes
  the amount of text: the landing page, for example, is long, though what's below the fold
  matters less. Needs a design pass before any code.
- **Copy button failures.** If the browser refuses clipboard access, Copy does nothing and says
  nothing, so a teller may paste something else. Show an error or select the link. `copyLink` in
  `packages/client/src/components/Lobby.tsx`.
- **Round ordering.** `rounds.createdAt` is stored to the second, so two rounds started in the
  same second have no defined order, and "current round" and "latest result" depend on it.
- **Ballot order in the database.** Closing a round removes the link between voter and ballot, but
  `votes` and `vote_records` keep their insertion order, so someone with a copy of the database
  could match them up. Rewrite a round's votes in random order at `closeVoting`.
- **Number of Members hint.** The create form says a blank field counts a majority against votes
  cast, but not that officers need a majority of the full membership. Add that, and keep the field
  optional. `packages/client/src/pages/Home.tsx`.
- **Accessibility basics.** Keep focus inside open dialogs, return it on close, announce vote
  counts, and respect reduced motion. [Checklist](ACCESSIBILITY.md#known-issues--todo)
- **Database package upgrades.** drizzle-orm 0.45, drizzle-kit 0.31, libsql 0.18, better-sqlite3 13.
  A trial passed build, lint and tests; check against Turso and run `db:generate` before deploying.
- **Build tool upgrades.** Vite 8, Vitest 5, `@vitejs/plugin-react` 6. Clears most dev-only audit
  advisories. Vitest 5 reuses existing spies, so `reveal` in `disclosure.test.ts` needs
  `broadcast.mockClear()` after its `spyOn`.
- **React Router 7 and Zod 4.** Separate PRs; these clear the main advisories left in production
  packages after the database upgrades.
- **Google sign-in (Phase 5).** Optional, so people can return on another device without a
  duplicate entry. [Spec](SOCIAL_AUTH_PLAN.md)

## Later

- **Browser tests.** A multi-person election driven through the real UI with Playwright,
  plus an `e2e` job in CI.
  [Plan](E2E_TESTING_PLAN.md)
- **More client tests.** Remaining pure helpers, then a component-test harness.
  [Plan](CLIENT_TESTS_PLAN.md#possible-additions)
- **Versioned migrations.** Replace the hand-rolled `migrations.ts` with drizzle-kit.
  [Rationale](LONG_RUNNING_ELECTIONS_PLAN.md#cross-cutting)
- **Accessibility audits.** Contrast, touch targets, keyboard and screen readers.
  [Checklist](ACCESSIBILITY.md#known-issues--todo)
- **tRPC 11 with TanStack Query 5.** Upgrade together; the tRPC client depends on the query library.
- **Other major versions.** React 19, Express 5, Tailwind 4, ESLint 10, TypeScript 7. No urgency.
- **Move the shared preview tools to the home repo.** `scripts/preview/` serves several projects, so
  it belongs in `neolefty/home` with the other server config. The rollout is done, so this can start.
  [Notes](PREVIEWS_PLAN.md#notes-and-open-questions)
- **Preview link hardening.** Small fixes to the copied preview key and the access gate; only
  previews are affected. [List](PREVIEWS_PLAN.md#link-and-gate-follow-ups)

## Ideas

Not committed to; each has open questions.

- **In-app guidance reader.** Study material on Bahá'í elections, readable without leaving the
  app. Design direction agreed; check republication terms first.
  [Design](IN_APP_GUIDANCE_PLAN.md)
- **Minority provision for ties.** In a by-election tie, let tellers record who was elected
  without a re-vote. They decide; the app never asks for anyone's minority status.
  [Notes](MINORITY_TIEBREAK_DESIGN.md)
- **More votes cast than the body size.** Should majority then be counted against the votes cast
  instead? Today the base stays the body size, so with size 3 and votes 2-1-1-1, the name with 2
  of 5 votes is shown as elected, and a 2-2 tie reads "No majority yet (2 needed)". Should
  tellers also be told that the numbers don't match? `getOfficerMajority` in
  `packages/shared/src/voting.ts`.
- **Changing the Eligible Members list during a vote.** For now, tellers can add and remove names
  at any point in a round, which causes two small problems:
  - If fewer names than vacancies are listed, adding or removing one changes how many names later
    ballots must hold, so ballots in one round can differ. `getRequiredNames` in
    `packages/server/src/routers/round.ts`.
  - If a tied name is removed before the results are shared, the re-vote dialog that opens by itself
    still lists it, so the server refuses to start the round. Cancelling and pressing Start Re-vote
    works, but leaves that name out, so a two-way tie becomes a re-vote with one name.
    `onTieRunoff` in `packages/client/src/components/TellerReview.tsx`.

  Should adding and removing be blocked from the start of a round until its results are shared
  (fixing a spelling would stay allowed)? That would settle both.

  A related question it would not settle: if a tied name is removed after the results are shared, the
  summary card still lists it as tied, above a re-vote ballot without it. Hide it, or mark it as
  removed? `getByElectionSummary` in `packages/client/src/components/byElectionSummary.ts`.
- **Adding many names at once** to a by-election's Eligible Members list.
