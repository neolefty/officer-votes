# Architecture review

**Status:** not started. A first survey of the code on 2026-12-25 gave the findings below. The one
urgent problem, several ballots from one voter, has its fix in
[#24](https://github.com/neolefty/officer-votes/pull/24).

**Goal:** decide which structural changes are worth making before End Election, sign-in and
versioned migrations build on the current shape. The output is a short list of decisions and
roadmap items, not a rewrite. The app is about 5,000 lines; it doesn't need layers for their
own sake.

**Next step:** settle the questions below in order, checking each finding against the code first.
Findings are confirmed by reading or running the code unless marked *suspected*.

## Questions to settle

### 1. Do we need both database drivers?

The current deployment runs a SQLite file on a home server; Turso is only an option, for if we ever
need something more reliable. Supporting both drivers is the stated reason `closeVoting` has no
transaction, and why rows affected are read two ways. If one driver can serve dev, tests and
production (libsql also opens local files), questions 2 and 3 get simpler.

### 2. How should state changes be made safe when requests overlap?

Some writes carry their own conditions (`end`, `cancel`, the first ballot). Others check first and
write afterwards:

- `round.start`: two overlapping starts can leave two rounds open, one of them invisible.
- `closeVoting` updates by id alone, so a close racing a cancel can bring the round back.
- `changeVote`: a change that lands just after the close reports success, but the earlier ballot is
  the one counted.

Consider one helper for round transitions, database constraints (one open round per election, one
ballot per voter per round), and conditions inside each ballot write. **Do this before End
Election**, which adds another state for every one of these to check.

### 3. How will versioned migrations avoid losing votes?

SQLite changes some columns only by rebuilding the table, and with foreign keys on, dropping
`rounds` deletes every vote with it. `migrations.ts` also hides all errors: its own `rounds` rebuild
is harmless on current databases only because it fails. Require a migration test on a database that
already holds votes.

### 4. What should real-time events carry?

The client treats every event as "refetch" and ignores the contents, which works well. But the
server still sends full payloads, and `vote_status` tells every client who has voted, while
`election.get` tells only tellers. Decide who may see that, and consider events that carry only a
name and an id. Also: a database error in the `/events` handler stops the server, and events reach
only clients of the same process, so either document "one instance" or change it.

### 5. Where is a result turned into what people see?

`RoundResults`, `ElectionLog` and `TellerReview` each work out the most votes and ties from the
tallies, and End Election's summary would be a fourth. One pure function could serve them all and be
unit-tested. On the server, officer and by-election results are redacted separately
(`getRoundResult` in `utils.ts`); it is correct today, but is easier to get wrong than one function.

### 6. What does sign-in need from identity?

The token is found by parsing the page address (`packages/client/src/trpc.ts`), and the
`election.get` cache isn't keyed by election, so moving between two elections without a reload may
briefly show the wrong one (*suspected*). Settle this with the
[sign-in spec](SOCIAL_AUTH_PLAN.md).

## Also in scope

- `Election.tsx` and `Lobby.tsx`, about 420 lines each, mix data, rules and layout the most. Split
  them as part of "Declutter the screens", not before it.
- Ballot order in the database can still match voters to ballots after a round closes, for someone
  with a copy of the file. [#16](https://github.com/neolefty/officer-votes/pull/16) adds that to the
  roadmap; the at-rest claim in `LONG_RUNNING_ELECTIONS_PLAN.md` needs correcting too.

## Leave alone

- `voting.ts`, and `getOfficerMajority` as the only place majority is decided
- `selectView.ts`, the one place that decides what someone sees
- Refetching on any event, rather than patching client state from payloads
- The auth tiers; the survey found none wrong

## Not looked at yet

Turso's behavior under overlapping requests, backups (the home server has no backup job),
real-time events under load or behind the production proxy, and the client in a real browser.
