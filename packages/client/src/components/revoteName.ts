import { ROUND_NAME_MAX_LENGTH } from '@officer-election/shared';
import { formatVacancies } from './formatVacancies';

/** Suggested name for a re-vote: the tied names, or the vacancies if those don't fit. */
export function defaultRevoteName(names: string[], vacancyCount: number): string {
  const withNames = `Re-vote: ${names.join(', ')}`;
  return withNames.length <= ROUND_NAME_MAX_LENGTH
    ? withNames
    : `Re-vote for ${formatVacancies(vacancyCount)}`;
}
