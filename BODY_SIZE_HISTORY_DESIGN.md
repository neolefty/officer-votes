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
2. The teller closes voting, sees "Majority" (3 of 5; 3 needed), and reveals with "Show who
   was elected only" (`top_no_count`).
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
  majority, and the threshold. The tellers' review (`getCloseVotingResult`), every displayed
  result (`getRoundResult`, both in `packages/server/src/utils.ts`) and the `top_no_count` check
  (`round.end`) all call it. Before, each had its own copy of the rule.
- **Abstentions never count toward a majority.** The three copies had drifted on this once
  (`round.end` counted abstentions until 4f53783 fixed it on main). The shared helper keeps them
  from drifting again.
- **A tie is never a majority.** If more votes are cast than the body size, two names can each
  pass half of it (2-2 with a body size of 3). Neither is elected.
- **Hint under Number of Members** (`packages/client/src/components/Lobby.tsx`): *"Changing this
  recounts every round in this election, including rounds already announced."*
- **Tests.** `packages/server/src/routers/round.body-size-history.test.ts` pins the live
  behaviour: a correction recounts a revealed round, setting the value back restores it,
  clearing the value recounts against votes cast, and both the tellers' review and the reveal
  check use the value as corrected during review. It also covers the abstention case. `voting.test.ts` covers the
  helper.

## Known consequences, left as they are

- **A name shown without counts and without a majority.** After a correction, a `top_no_count`
  round reads "Most votes: Alice" with no counts. That is a disclosure state the teller did not
  pick at reveal, but the teller made the correction and can explain it to the assembly.
- **A recount can hint at a hidden count.** A `top_no_count` round shows no counts, but it does
  show whether there is a majority and how many votes that takes. If the round reads "Elected"
  with a body size of 5 (3 needed) and "No majority yet (5 needed)" once that is corrected to 9,
  anyone who saw both knows the count was 3 or 4. This takes a correction after sharing, and it
  says nothing about how any one person voted.
- **A mid-review edit can remove the option tellers had chosen.** The review itself stays
  current: it is part of election state (`pendingResult`), which every client refetches on
  `election_updated`. If the edit removes the majority, "Show who was elected only" is grayed out
  and the server refuses it. Nothing switches tellers to another option, because the others show
  counts or nothing at all.
  [PR #18](https://github.com/neolefty/officer-votes/pull/18) shares the chosen option between
  tellers and, in this case, disables Share until one of them chooses again. Without it, the
  option stays selected on each teller's own screen and pressing Share explains the refusal.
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
- **Re-vote scoring with more than one vacancy** is handled in
  [PR #16](https://github.com/neolefty/officer-votes/pull/16), which stores on each re-vote the
  number of vacancies it fills.
- **Names** are resolved live, so renaming a participant or an eligible member changes the name
  shown in past results. That is display only, and is what a typo correction should do.
