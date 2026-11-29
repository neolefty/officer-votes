# Client Tests — Plan

What the client's unit tests cover today, and what could be added next.

Companion docs: `TESTING_PLAN.md` owns the server-integration matrix (router
tests against a real SQLite DB). `E2E_TESTING_PLAN.md` owns browser e2e
(Playwright, several participants, SSE propagation) and CI. This doc sits
between them: client logic that is cheaper to check in vitest than in a
browser. Anything about one participant's screen updating when another acts
belongs in the e2e plan, not here.

## Covered now: pure logic, no DOM

These run under the existing root `vitest.config.ts` (node environment,
`packages/*/src/**/*.test.ts`) with no extra dependencies. Each target was
pulled out of its component or hook into a plain module.

| Module | Test file | What is checked |
|---|---|---|
| `packages/client/src/pages/selectView.ts` — `selectView` | `selectView.test.ts` | Which main view a person sees: ballot, change-mode ballot, waiting, set-aside notice (never a ballot), preparing results, latest result, lobby, participant list, log. Also when the closing-time banner and teller controls show. |
| `packages/client/src/components/candidateOptions.ts` — `getCandidateOptions` | `candidateOptions.test.ts` | Names on a ballot: removed names left off a by-election ballot, a re-vote limited to `eligibleCandidateIds`, set-aside participants left off an officer ballot, case-insensitive sorting, the Teller badge. |
| `packages/client/src/hooks/sseParser.ts` — `createSSEParser` | `sseParser.test.ts` | Event-stream parsing: whole events, events split across chunks, heartbeat comments, malformed JSON. |

Fixture builders (`makeState`, `makeByElectionState`, `makeParticipant`,
`makeCandidate`, `makeRound`) are in `packages/client/src/test/fixtures.ts`.

Not covered by `selectView`: the closing-time lock. `isLocked` comes from the
timer-driven `useClosingTime` hook, and its effect on the view is a `useEffect`
in `Election.tsx` that drops change mode, plus a `locked` prop that hides the
Change/Withdraw buttons in the waiting view. None of that is a pure decision,
so it is left to a component test or e2e.

## Possible additions

### Pure helpers (no new dependencies)

- `formatRemaining` in `hooks/useClosingTime.ts` — already exported.
- `getDisclosureCopy` / `getByElectionDisclosureCopy` in
  `components/EndRoundModal.tsx` — pure but not exported. The default
  disclosure level (officer: `top_no_count` with a majority, else `top`;
  by-election: `top`) is inline in the `closeVoting` `onSuccess` handler and
  would need extracting first.
- Token helpers in `trpc.ts` (`getToken`, `setToken`, `clearToken`) — these
  read `window.location` and `localStorage`, so they need those stubbed or the
  jsdom environment below.

### Component tests (need a harness)

Nothing below can run until a component-test harness exists:

- Add `jsdom` or `happy-dom`, `@testing-library/react` and
  `@testing-library/user-event` as dev dependencies.
- Widen the vitest `include` to `packages/*/src/**/*.test.{ts,tsx}`.
- Keep node as the default environment; opt in per file with
  `// @vitest-environment jsdom`.
- Call `afterEach(cleanup)` in each file (or a setup file): vitest globals are
  off, so Testing Library does not register its own cleanup.
- Mock the `../trpc` module with a small fake whose `useMutation` returns
  `{ mutate: vi.fn(), isPending: false }` and records the options it was given,
  so a test can call `onSuccess` / `onError` itself.

Candidates, roughly in order of value:

- **`RoundResults.tsx` disclosure matrix.** `none` shows no names or counts
  (only the total votes cast); `top_no_count` shows names without counts;
  an officer round without a majority reads "Most votes:", never "Elected:";
  tie rendering for both election types. `ElectionLog.tsx` repeats the
  top-names and by-election logic (`LogResultBody`, `ByElectionTopLog`) and
  needs the same matrix.
- **`VotingRound.tsx` submit flow.** Submit is disabled until a name or Abstain
  is chosen; a name sends its id and Abstain sends `candidateId: null`; change
  mode calls `round.changeVote` rather than `round.vote`; a server error is
  shown.
- **`EndRoundModal.tsx` disclosure defaults and gating.** The default level per
  election type and majority; `top_no_count` disabled for an officer round
  without a majority; the level sent by Share Results; Escape and a backdrop
  click close the confirm step but not the disclose step.
- **`ConfirmDialog.tsx`.** Cancel has initial focus; Escape cancels; a backdrop
  click cancels and a click inside does not.
- **`Lobby.tsx`.** Set aside does not mutate until confirmed, and its dialog
  closes when the target stops being eligible; teller-only buttons are absent
  for voters. The same two checks apply to "Step down as teller" and "Make
  teller", which gained confirm dialogs in #12: no mutation until confirmed,
  and the dialog closes when its target stops being eligible.
- **`TellerControls.tsx` Cancel Round.** Confirm sends the round id captured
  when the dialog opened; nothing is sent without confirm; the dialog closes if
  that round stops being the open one.

### Judged not worth client tests

Simple forms (`JoinForm`, `StartRoundModal`, `Home`), styling and copy
snapshots, tRPC / react-query wiring, and timer behaviour (`useClosingTime`
ticking, SSE reconnect and health checks). The e2e plan covers the wiring; the
rest changes too often or carries too little logic to repay a test.
