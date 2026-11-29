# Body size and past rounds — decision

Status: **decided, shipped on this branch.** Majority is always counted against the election's
**current** body size. Correcting the body size recounts every round, including rounds already
revealed. This is intended; do not snapshot the base on the round.

## The behaviour

In an officer round, majority means more than half of the base, where the base is
`election.bodySize` if it is set and otherwise the number of votes cast. Every time the server
builds a result it reads the election's current `bodySize`. Nothing on the round records which
base was in effect when the round was closed or revealed.

So when a teller changes the body size, finished rounds are recounted:

1. Body size is set to 5. Three members vote for Alice in the round for Chair.
2. The teller closes voting, sees "Majority" (3 of 5; 3 needed), and reveals with "Show top
   recipient(s) only" (`top_no_count`).
3. Everyone's Latest screen shows **Elected: Alice**, "Majority achieved".
4. The teller corrects the body size to 9 on the Participants tab.
5. Every client refetches. The round now reads **Most votes: Alice**, "No majority yet
   (5 needed)".

It works the other way too: a round with no majority against a 9-member body becomes "Elected"
if the body size is cleared (base becomes votes cast, 3 of 3) or corrected downward.

## Why this is correct

This was first reported as a bug ("an announced outcome changes after the fact"), with a
proposal to store the base on the round when voting closes. The owner decided against it:

- **The body size is a fixed fact about the institution.** In the elections this app serves, the
  number of members does not change during an election. The only reason to edit the field is
  that it was entered wrong.
- **So an edit is a correction, and a correction should reach every round.** If Alice was
  announced elected with 3 of a mistyped 5 and the body is really 9, she was not elected. The
  app showing that is the app catching up with reality.
- **Live counting is self-correcting.** A mistaken edit is undone by setting the value back, and
  every round returns to what it showed before. A stored base would lock a typo into every round
  closed while the typo stood, and would need a separate "recount" action to get out of it.
- **Tellers are trusted.** The app does not guard the field or restrict when it can be edited.

## What changed on this branch

- **One rule, one place.** `getOfficerMajority(voteCounts, bodySize)` in
  `packages/shared/src/voting.ts` returns the base, the top count for a name, whether there is a
  majority, and the threshold. The teller's review (`round.closeVoting`), the `top_no_count`
  check (`round.end`) and every displayed result (`getRoundResult` in
  `packages/server/src/utils.ts`) all call it. Before, each had its own copy of the rule.
- **Abstentions no longer count toward the `top_no_count` check.** The copy in `round.end` took
  the highest count including abstentions, while the review and the displayed result excluded
  them. With 3 abstentions and 2 votes for one name out of 5, a direct API call could reveal
  "elected, without counts" with no majority. The UI never offered this, because it follows the
  review. The shared helper excludes abstentions everywhere.
- **Hint under Number of Members** (`packages/client/src/components/Lobby.tsx`): *"Changing this
  recounts every round in this election, including rounds already announced."*
- **Tests.** `packages/server/src/routers/round.body-size-history.test.ts` pins the live
  behaviour: a correction recounts a revealed round, setting the value back restores it,
  clearing the value recounts against votes cast, and the reveal check uses the value as
  corrected during review. It also covers the abstention case. `voting.test.ts` covers the
  helper.

## Known consequences, left as they are

- **A name shown without counts and without a majority.** After a correction, a `top_no_count`
  round reads "Most votes: Alice" with no counts. That is a disclosure state the teller did not
  pick at reveal, but the teller made the correction and can explain it to the assembly.
- **Stale review when a second teller edits mid-review.** The review a teller sees is computed
  at close and held in the open modal. If another teller changes the body size before the
  reveal, the modal can offer "Show top recipient(s) only" and the server refuses it (or the
  reverse), with a message that states the base it used. A single teller cannot hit this: the
  modal blocks the Participants tab. If it ever matters, have the modal refetch on
  `election_updated`.
- **Setting a body size for the first time mid-election** also recounts earlier rounds, which
  were counted against votes cast until then. This is consistent with "the body always had N
  members and it had not been entered yet", but it is the largest change a single edit can make.
- **The Log tab does not show majority** for officer rounds, only names (and counts for
  `top`/`all`). The visible recount is on the Latest tab, which shows the most recent revealed
  round while no round is voting or closed.

## Options considered and not taken

| Option | Why not |
|---|---|
| Store the base on the round at close | Locks a mistyped body size into finished rounds; contradicts "an edit is a correction" |
| Store it at round start, or at reveal | Same objection, with worse handling of mid-round or mid-review corrections |
| Keep live, annotate "announced with 5, now counted against 9" | Needs the stored base anyway, and puts two outcomes on screen for one round |
| Refuse edits while a round is closed or after a reveal | Teller-proofing, and blocks the legitimate correction |
| Store at close, plus an explicit "recount past rounds" action | More machinery to arrive at what live counting already does |

Revisit only if the app starts serving bodies whose size really changes during an election.

## Related, not addressed here

- **`vacancyCount` (by-elections)** is read live in the same way, but cannot change after
  creation: there is no procedure for it and the home screen always sends `1`.
- **Re-vote scoring with more than one vacancy** (read from the code, not tested): a re-vote
  round is scored with `selectWinners(tallies, election.vacancyCount)`, not with the number of
  vacancies still open (`seatsContested`). With `vacancyCount > 1`, possible through the API
  (max 20) but not the UI, a re-vote could elect more people than there are vacancies left.
  Worth its own look.
- **Names** are resolved live, so renaming a participant or an eligible member changes the name
  shown in past results. That is display only, and is what a typo correction should do.
