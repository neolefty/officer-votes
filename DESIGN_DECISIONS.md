# Design decisions

Things we've deliberately chosen not to build, and why, so they aren't proposed again from scratch.
"Not now" is not "never": when someone asks for one, move it to [ROADMAP.md](ROADMAP.md).

The principles behind these choices are in [AGENTS.md](AGENTS.md#design-principles).

## By-elections without a list of eligible members

**Decision (December 2026):** not now. Nobody has asked for it.

Today tellers must enter the Eligible Members list, and voters choose from it. The alternative is a
by-election mode where tellers skip the list and voters write in names.

**Combining votes for the same person** belongs with this. Voters who write in names will spell them
differently (Johnny and Jonnie, Ariel and Aireal), so tellers would need a way to count two spellings
as one person. Without write-ins there is little need for it:

- **By-elections:** everyone picks from the same list, and tellers can correct a spelling at any time.
- **Officer elections:** people type their own names when they join, so someone who joins twice can
  appear twice and split their votes. Tellers can set the extra entry aside, which takes it off the
  ballot. If they notice only after voting closes, they can set it aside and hold another round.

**If it's requested,** settle these first:

- When tellers can combine names: only while reviewing results, or also while voting is open?
- Which spelling is kept, and how does the log record the change?
- What happens to a ballot that names the same person under both spellings?
- Who checks that a written-in person is eligible, and when?
- Combining must never show tellers which names shared a ballot.
