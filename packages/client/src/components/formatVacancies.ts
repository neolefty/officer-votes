/** "1 name", "2 names". */
export function formatNames(count: number): string {
  return `${count} ${count === 1 ? 'name' : 'names'}`;
}

/** "1 vacancy", "2 vacancies". */
export function formatVacancies(count: number): string {
  return `${count} ${count === 1 ? 'vacancy' : 'vacancies'}`;
}
