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

- **Copy button failures.** If the browser refuses clipboard access, Copy does nothing and says
  nothing, so a teller may paste something else. Show an error or select the link. `copyLink` in
  `packages/client/src/components/Lobby.tsx`.
- **Round ordering.** `rounds.createdAt` is stored to the second, so two rounds started in the
  same second have no defined order, and "current round" and "latest result" depend on it.
- **Accessibility basics.** Keep focus inside open dialogs, return it on close, announce vote
  counts, and respect reduced motion. [Checklist](ACCESSIBILITY.md#known-issues--todo)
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
- **PR previews for the other projects.** Finish the pomodorogue and generals-royale rollout.
  [Status](PREVIEWS_PLAN.md#remaining-steps)
- **Preview link hardening.** Small fixes to the copied preview key and the access gate; only
  previews are affected. [List](PREVIEWS_PLAN.md#link-and-gate-follow-ups)

## Ideas

Not committed to; each has open questions.

- **In-app guidance reader.** Study material on Bahá'í elections, readable without leaving the
  app. Design direction agreed; check republication terms first.
  [Design](IN_APP_GUIDANCE_PLAN.md)
- **Minority provision for ties.** Resolve a tie without a re-vote when exactly one of those
  tied belongs to a minority. [Exploration](MINORITY_TIEBREAK_DESIGN.md)
- **Ballots with several names.** With several vacancies, each ballot still holds one name.
  Decide whether voters should name as many people as there are vacancies.
- **Adding many names at once** to a by-election's Eligible Members list.
