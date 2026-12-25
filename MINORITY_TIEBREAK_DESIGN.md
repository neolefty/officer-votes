# Minority Provision for Ties — Design Notes

Status: **idea, not scheduled.** Direction: the tellers decide and the app records it. The UI
questions at the end are open.

## What the guidance says

Quotes checked against the linked pages on 2026-12-25. Several of those pages are compilations
that excerpt letters; the original letters were not seen.

- **A person who represents a minority is elected without a re-vote** when a vote ends in a tie.
  Shoghi Effendi's instruction is that they be "unhesitatingly" given priority "without there
  being a re-vote to break the tie" ([compilation][rd]). Where it is obvious, this is not optional.
- **Any doubt means a re-vote.** "In all cases of doubt, or when the issue is unclear or likely to
  provoke disputation, the tie should be broken by a revote" (13 Sept 1988, [same][rd]).
- **What counts as a minority is for each National Assembly to define**, and countries differ. Sex
  is not a consideration ([same][rd]).
- **Three tied, two of them minorities:** "another vote should be taken to select between the two
  minorities" ([letter][three]).
- **A re-vote is limited to those tied.** "Only those who are tied to be voted for on that ballot"
  (18 May 1982, [Lights of Guidance 86][log]).

### It does not apply to officer elections

A tied vote "occurs only in an election decided by plurality vote" (Universal House of Justice,
25 Jan 1967, quoted in the [UK guidance notes][uk]). Officers need a majority of the members. Until
someone has one, voting is repeated and everyone remains eligible; it "should not be confined to
those receiving the highest number of votes" ([Lights of Guidance 99][log]). Officer rounds
already work this way: the next round lists everyone.

By-elections are decided by most votes, so the provision should apply to them. That is an
inference: no source found names by-elections, though the UK notes say "a tie in any election".

## Direction

The tellers know the people, their National Assembly's definition, and whether anyone would
dispute it. The app does not. So:

- **The app never asks for or stores anyone's minority status**, and never suggests who might
  qualify.
- **By-elections only.** When the review shows a tie, tellers can record who was elected without a
  re-vote, as an alternative to starting one. The app does not check the choice.
- **A re-vote stays the default**, which also suits every doubtful case.

An earlier draft leaned toward marking status on each name in advance and applying the rule
automatically. Not taken: it collects a sensitive attribute about everyone to settle a rare case,
and automates a judgment the guidance leaves to people.

### Rough shape

- `selectWinners` keeps reporting the tie. The tellers' decision is stored on the round and applied
  when results are built, so the tally and the tie stay visible in the record.
- With several vacancies, tellers may name as many people as there are vacancies left in the tie.
- For three tied with two minorities, the re-vote dialog would need to let tellers remove a name.
  Today it is fixed to everyone tied.

## Until then

Tellers can share the tie, close the re-vote dialog, and announce who was elected. The app's
results and log will still show a tie.

## Open questions

- **What do voters see?** Options: only who was elected; that there was a tie and who was elected;
  or the reason too. Naming the reason labels a person in front of everyone.
  [New Zealand's guidance for tellers][nz] is worth reading here.
- **What does the log keep?** Perhaps "Elected after a tie, without a re-vote", with no reason.
- **How does it combine with disclosure levels?** Under "elected only", should the tie show at all?
- **When do tellers decide:** during the review, before sharing, or also after the tie is shared?
- **What does the app say to tellers?** A short neutral hint, a link to guidance, or nothing.
- **Can it be undone** if the tellers choose the wrong name?

[rd]: https://bahai-library.com/compilation_defining_minority_tie
[three]: https://bahai-library.com/uhj_clarification_electoral_process
[log]: https://bahai-library.com/hornby_lights_guidance.html&chapter=1
[uk]: https://resources.bahai.org.uk/wp-content/uploads/Elections-210811.pdf
[nz]: https://guidelines.bahai.org.nz/wp-content/uploads/2022/08/Tellers-Responsibilities.pdf
