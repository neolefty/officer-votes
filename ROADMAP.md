# Roadmap

What to work on, roughly in order. One line or two per item; the detail lives in the linked
design docs.

**Keeping it current:** add an item when you defer something, and remove it in the PR that
ships it (git history is the record of what's done). When a design doc is fully shipped, move
it to `docs/archive/`. When you stop partway, record the status and next step in the item's design
doc (or here, if it has none) and commit it, rather than leaving a separate handoff note. Work already in review is listed under
[open pull requests](https://github.com/neolefty/officer-votes/pulls), not here.

## Now

- **End Election (Phase 4).** Tellers can end an election, leaving a read-only summary, and
  reopen it if needed. Settle the open decisions first.
  [Plan](LONG_RUNNING_ELECTIONS_PLAN.md#phase-4--explicit-end-election)
- **30-day deletion.** Elections are deleted 30 days after creation, however active they are.
  Decide what should extend that; needed before End Election ships.
  [Plan](LONG_RUNNING_ELECTIONS_PLAN.md#settle-before-building)

## Next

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
- **PR previews for the other projects.** Finish the pomodorogue and generals-royale rollout.
  [Status](PREVIEWS_PLAN.md#remaining-steps)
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
- **By-elections with several vacancies.** The server accepts up to 20, but the create form
  always sends 1.
- **Adding many names at once** to a by-election's Eligible Members list.
