import type { CloseVotingResult, DisclosureLevel } from '@officer-election/shared';

/**
 * Text of the tellers' Share button. It names what will be shared, because
 * another teller's pick can change the highlighted option just before a tap,
 * and sharing can't be undone. Null = a teller has to choose first.
 */
export function getShareLabel(results: CloseVotingResult, level: DisclosureLevel | null): string {
  switch (level) {
    case null:
      return 'Choose an option to share';
    case 'none':
      return 'Finish without sharing results';
    case 'all':
      return 'Share: all results';
    case 'top':
    case 'top_no_count':
      return shareTopLabel(results, level === 'top' ? 'with counts' : 'without counts');
  }
}

function shareTopLabel(results: CloseVotingResult, counts: string): string {
  if (results.electionType === 'officer') {
    // `top_no_count` needs a majority, so it always names who was elected.
    return counts === 'with counts'
      ? 'Share: most votes, with counts'
      : 'Share: who was elected, without counts';
  }
  const { selection } = results;
  if (selection.outcome === 'no_votes') return 'Share: no votes were cast';
  if (selection.outcome === 'decisive') return `Share: who was elected, ${counts}`;
  return selection.decisiveWinners.length === 0
    ? `Share: who tied, ${counts}`
    : `Share: who was elected and who tied, ${counts}`;
}
