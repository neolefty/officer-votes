/** "1 vacancy", "2 vacancies". */
export function formatVacancies(count: number): string {
  return `${count} ${count === 1 ? 'vacancy' : 'vacancies'}`;
}
