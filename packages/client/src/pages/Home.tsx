import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { trpc, setToken } from '../trpc';
import type { ElectionType } from '@officer-election/shared';

export default function Home() {
  const [electionName, setElectionName] = useState('');
  const [yourName, setYourName] = useState('');
  const [bodySize, setBodySize] = useState('');
  const [vacancyCount, setVacancyCount] = useState('1');
  const [electionType, setElectionType] = useState<ElectionType>('officer');
  const [allowAbstain, setAllowAbstain] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [mode, setMode] = useState<'create' | 'join' | null>(null);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const createMutation = trpc.election.create.useMutation({
    onSuccess: (data) => {
      setToken(data.code, data.token);
      navigate(`/e/${data.code}`);
    },
    onError: (err) => setError(err.message),
  });

  const joinMutation = trpc.election.join.useMutation({
    onSuccess: (data, variables) => {
      setToken(variables.code, data.token);
      navigate(`/e/${variables.code}`);
    },
    onError: (err) => setError(err.message),
  });

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!electionName.trim() || !yourName.trim()) return;
    if (electionType === 'by_election') {
      createMutation.mutate({
        name: electionName.trim(),
        tellerName: yourName.trim(),
        electionType: 'by_election',
        // The input is required and limited to whole numbers 1–20, so the form
        // can't be submitted with anything else.
        vacancyCount: Number(vacancyCount),
        allowAbstain,
      });
      return;
    }
    const size = bodySize.trim() ? parseInt(bodySize, 10) : undefined;
    createMutation.mutate({
      name: electionName.trim(),
      tellerName: yourName.trim(),
      electionType: 'officer',
      bodySize: size && size >= 1 && size <= 100 ? size : undefined,
      allowAbstain,
    });
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!yourName.trim() || !joinCode.trim()) return;
    joinMutation.mutate({ code: joinCode.trim().toUpperCase(), name: yourName.trim() });
  };

  const resetForm = () => {
    setMode(null);
    setError('');
    setElectionName('');
    setYourName('');
    setBodySize('');
    setVacancyCount('1');
    setElectionType('officer');
    setAllowAbstain(false);
    setJoinCode('');
  };

  return (
    <div className="flex flex-col items-center min-h-screen px-4 py-10 sm:py-16">
      <div className="w-full max-w-md">
        <h1 className="text-3xl font-bold text-center mb-3">Election</h1>
        <p className="text-center text-gray-600 mb-8">
          A simple way for a Spiritual Assembly, council, or other body to elect its officers, or
          fill a vacancy, by secret ballot &mdash; each member voting from their own phone or
          computer.
        </p>

        {mode === null && (
          <>
            <div className="space-y-4">
              <div>
                <button
                  onClick={() => setMode('create')}
                  className="w-full py-3 px-4 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition"
                >
                  Start an Election
                </button>
                <p className="text-xs text-gray-500 text-center mt-1.5">
                  You&apos;ll be its first teller.
                </p>
              </div>
              <button
                onClick={() => setMode('join')}
                className="w-full py-3 px-4 bg-gray-200 text-gray-800 rounded-lg font-medium hover:bg-gray-300 transition"
              >
                Join with a Code
              </button>
            </div>

            <dl className="mt-10 space-y-4 text-sm">
              <div>
                <dt className="font-medium text-gray-800">No nominations, no campaigning.</dt>
                <dd className="text-gray-600">
                  Each person votes, in private, for whoever they feel is best suited to serve.
                </dd>
              </div>
              <div>
                <dt className="font-medium text-gray-800">Tellers guide the process.</dt>
                <dd className="text-gray-600">
                  They open each round of voting, review the result privately, and choose how much
                  of it to share.
                </dd>
              </div>
              <div>
                <dt className="font-medium text-gray-800">Ballots are anonymous.</dt>
                <dd className="text-gray-600">
                  No one, including the tellers, can see how anyone voted.
                </dd>
              </div>
              <div>
                <dt className="font-medium text-gray-800">Nothing to install.</dt>
                <dd className="text-gray-600">
                  Share a six-character code or a link; members join with just their name.
                </dd>
              </div>
            </dl>
          </>
        )}

        {mode === 'create' && (
          <form onSubmit={handleCreate} className="space-y-4">
            <p className="text-sm text-gray-600 mb-4">
              You&apos;ll be this election&apos;s first teller. You can name additional tellers and hold as many rounds of voting as you need.
            </p>
            <fieldset className="space-y-2">
              <legend className="block text-sm font-medium mb-1">Election Type</legend>
              <label className={`flex items-start gap-3 p-3 border-2 rounded-lg cursor-pointer transition ${
                electionType === 'officer' ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:border-gray-300'
              }`}>
                <input
                  type="radio"
                  name="election-type"
                  value="officer"
                  checked={electionType === 'officer'}
                  onChange={() => setElectionType('officer')}
                  className="mt-1"
                />
                <span className="text-sm">
                  <span className="block font-medium">Officer election</span>
                  <span className="block text-gray-500">Elect officers (Chair, Secretary, etc.) from among the members. A majority is needed to be elected.</span>
                </span>
              </label>
              <label className={`flex items-start gap-3 p-3 border-2 rounded-lg cursor-pointer transition ${
                electionType === 'by_election' ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:border-gray-300'
              }`}>
                <input
                  type="radio"
                  name="election-type"
                  value="by_election"
                  checked={electionType === 'by_election'}
                  onChange={() => setElectionType('by_election')}
                  className="mt-1"
                />
                <span className="text-sm">
                  <span className="block font-medium">By-election (fill a vacancy)</span>
                  <span className="block text-gray-500">Those with the most votes are elected. Tellers manage the list of names.</span>
                </span>
              </label>
            </fieldset>
            <div>
              <label htmlFor="election-name" className="block text-sm font-medium mb-1">
                Election Name
              </label>
              <input
                id="election-name"
                type="text"
                value={electionName}
                onChange={(e) => setElectionName(e.target.value)}
                placeholder={electionType === 'by_election' ? 'e.g., By-election for Assembly vacancy' : 'e.g., Assembly officers'}
                className="w-full p-3 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                autoFocus
              />
            </div>
            <div>
              <label htmlFor="your-name-create" className="block text-sm font-medium mb-1">
                Your Name
              </label>
              <input
                id="your-name-create"
                type="text"
                value={yourName}
                onChange={(e) => setYourName(e.target.value)}
                placeholder="Enter your name"
                className="w-full p-3 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>
            {electionType === 'officer' && (
              <div>
                <label htmlFor="body-size" className="block text-sm font-medium mb-1">
                  Number of Members <span className="text-gray-400 font-normal">(optional)</span>
                </label>
                <input
                  id="body-size"
                  type="number"
                  value={bodySize}
                  onChange={(e) => setBodySize(e.target.value)}
                  placeholder="e.g., 9 for a Local Spiritual Assembly"
                  min="1"
                  max="100"
                  className="w-full p-3 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
                <p className="text-xs text-gray-500 mt-1">
                  Used to calculate a majority. Leave blank to use the number of votes cast.
                </p>
              </div>
            )}
            {electionType === 'by_election' && (
              <div>
                <label htmlFor="vacancy-count" className="block text-sm font-medium mb-1">
                  Number of Vacancies
                </label>
                <input
                  id="vacancy-count"
                  type="number"
                  value={vacancyCount}
                  onChange={(e) => setVacancyCount(e.target.value)}
                  min="1"
                  max="20"
                  required
                  aria-describedby="vacancy-count-hint"
                  className="w-full p-3 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
                <p id="vacancy-count-hint" className="text-xs text-gray-500 mt-1">
                  How many people will be elected. Each ballot is for one name, however many vacancies there are.
                </p>
              </div>
            )}
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={allowAbstain}
                onChange={(e) => setAllowAbstain(e.target.checked)}
                className="mt-1"
              />
              <span className="text-sm">
                <span className="block font-medium">Allow abstaining</span>
                <span className="block text-gray-500">
                  Adds an Abstain choice to each ballot. Without it, a member who prefers not to vote simply doesn&apos;t submit a ballot.
                </span>
              </span>
            </label>
            {error && <p role="alert" className="text-red-600 text-sm">{error}</p>}
            <div className="flex gap-3">
              <button
                type="button"
                onClick={resetForm}
                className="flex-1 py-3 px-4 bg-gray-200 text-gray-800 rounded-lg font-medium hover:bg-gray-300 transition"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={createMutation.isPending || !electionName.trim() || !yourName.trim()}
                className="flex-1 py-3 px-4 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition disabled:opacity-50"
              >
                {createMutation.isPending ? 'Creating...' : 'Create'}
              </button>
            </div>
          </form>
        )}

        {mode === 'join' && (
          <form onSubmit={handleJoin} className="space-y-4">
            <div>
              <label htmlFor="join-code" className="block text-sm font-medium mb-1">
                Election Code
              </label>
              <input
                id="join-code"
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="ABC123"
                maxLength={6}
                className="w-full p-3 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent uppercase text-center text-2xl tracking-widest"
                autoFocus
              />
            </div>
            <div>
              <label htmlFor="your-name-join" className="block text-sm font-medium mb-1">
                Your Name
              </label>
              <input
                id="your-name-join"
                type="text"
                value={yourName}
                onChange={(e) => setYourName(e.target.value)}
                placeholder="Enter your name"
                className="w-full p-3 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>
            {error && <p role="alert" className="text-red-600 text-sm">{error}</p>}
            <div className="flex gap-3">
              <button
                type="button"
                onClick={resetForm}
                className="flex-1 py-3 px-4 bg-gray-200 text-gray-800 rounded-lg font-medium hover:bg-gray-300 transition"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={joinMutation.isPending || !yourName.trim() || joinCode.length !== 6}
                className="flex-1 py-3 px-4 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition disabled:opacity-50"
              >
                {joinMutation.isPending ? 'Joining...' : 'Join'}
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="w-full max-w-md mt-12 pt-6 border-t border-gray-200">
        <h2 className="text-sm font-medium text-gray-500 mb-2">
          On the Spirit of Bah&aacute;&apos;&iacute; Elections
        </h2>
        <figure className="border-l-2 border-gray-300 pl-4 my-4">
          <blockquote className="font-serif text-gray-700 leading-relaxed">
            They should disregard personalities and concentrate their attention on the qualities
            and requirements of office, without prejudice, passion or partiality.
          </blockquote>
          <figcaption className="text-xs text-gray-500 mt-2">
            &mdash;{' '}
            <a
              href="https://www.bahai.org/r/432385106"
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-600 hover:text-blue-800 hover:underline"
            >
              Shoghi Effendi, 1933
            </a>
          </figcaption>
        </figure>
        <p className="text-sm text-gray-600 mb-4">
          This is a tool for the tellers. The prayer, reflection, and consultation that surround an
          election happen outside it.
        </p>

        <div className="space-y-4 text-sm">
          <div>
            <h3 className="font-medium text-gray-700 mb-1">Bahá&apos;í World Centre</h3>
            <ul className="list-disc list-inside space-y-1 text-gray-600 ml-1">
              <li>
                <a
                  href="https://www.bahai.org/library/authoritative-texts/compilations/sanctity-nature-bahai-elections/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 hover:text-blue-800 hover:underline"
                >
                  The Sanctity and Nature of Bahá&apos;í Elections
                </a>
                <span className="text-gray-400 ml-1">(compilation)</span>
              </li>
              <li>
                <a
                  href="https://www.bahai.org/documents/the-universal-house-of-justice/regional-bahai-councils"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 hover:text-blue-800 hover:underline"
                >
                  Regional Bahá&apos;í Councils
                </a>
                <span className="text-gray-400 ml-1">(1997)</span>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-medium text-gray-700 mb-1">US National Spiritual Assembly</h3>
            <ul className="list-disc list-inside space-y-1 text-gray-600 ml-1">
              <li>
                <a
                  href="https://www.bahai.us/community/glsa"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 hover:text-blue-800 hover:underline"
                >
                  Guidelines for Local Spiritual Assemblies
                </a>
                <span className="text-gray-400 ml-1">(login required)</span>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-medium text-gray-700 mb-1">TallyJ Election App</h3>
            <ul className="list-disc list-inside space-y-1 text-gray-600 ml-1">
              <li>
                <a
                  href="https://officers.tallyj.com/guidance"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 hover:text-blue-800 hover:underline"
                >
                  Officer Election Guidance
                </a>
              </li>
            </ul>
          </div>
        </div>
      </div>

      <footer className="w-full max-w-md mt-10 pt-6 border-t border-gray-200 text-xs text-gray-500 space-y-2">
        <p>
          Election is free, non-commercial, and{' '}
          <a
            href="https://github.com/neolefty/officer-votes"
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 hover:text-blue-800 hover:underline"
          >
            open source
          </a>
          .
        </p>
        <p>
          It is not sponsored by any Bah&aacute;&apos;&iacute; institution. It is used by the{' '}
          <a
            href="https://midwestbahai.org"
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 hover:text-blue-800 hover:underline"
          >
            Regional Bah&aacute;&apos;&iacute; Council of the Midwestern States
          </a>{' '}
          and the{' '}
          <a
            href="https://wlbahai.org"
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 hover:text-blue-800 hover:underline"
          >
            Local Spiritual Assembly of the Bah&aacute;&apos;&iacute;s of West Lafayette, Indiana
          </a>
          .
        </p>
      </footer>
    </div>
  );
}
