import type { ByElectionSummary, SummaryName } from './byElectionSummary';
import { formatVacancies } from './formatVacancies';

const listNames = (names: SummaryName[]) => names.map((n) => n.name).join(', ');

/** Kept to a couple of lines, so the ballot below stays in reach on a phone. */
export default function ByElectionSummaryCard({ summary }: { summary: ByElectionSummary }) {
  const { elected, vacancies } = summary;
  return (
    <section
      aria-label="By-election summary"
      className="bg-white border rounded-lg px-4 py-3 mb-6 text-sm text-center break-words"
    >
      {elected.length > 0 && (
        <p>
          {vacancies && vacancies.open > 0 ? 'Elected so far' : 'Elected'}:{' '}
          <span className="font-semibold text-green-700">{listNames(elected)}</span>
        </p>
      )}
      <p className="text-gray-600">
        {!vacancies
          ? 'Some results were not shared.'
          : vacancies.open > 0
            ? `${formatVacancies(vacancies.open)} still open`
            : vacancies.total === 1
              ? 'Vacancy filled'
              : `All ${vacancies.total} vacancies filled`}
      </p>
      {vacancies && vacancies.open > 0 && vacancies.tied.length > 0 && (
        <p className="text-gray-600">Tied: {listNames(vacancies.tied)}</p>
      )}
    </section>
  );
}
