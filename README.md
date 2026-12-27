# Officer Election

A real-time voting application for Bahá'í-style elections, with anonymous voting and teller-controlled result disclosure. Supports both in-meeting officer elections that last minutes and by-elections that stay open for days or weeks.

Tellers are trusted: the app is a streamlined, flexible tool that supports a larger election process rather than being the process itself.

**Live instance:** https://vote.midwestbahai.org/

## Features

- **Two election modes** - Officer elections (majority required) and by-elections to fill a vacancy (most votes elected, re-vote on a tie)
- **Anonymous voting** - Votes are anonymized once a round closes; voter identity is never disclosed in results
- **Real-time updates** - SSE-powered live vote count and status
- **Flexible disclosure** - Teller chooses what results to share (who was elected, with or without vote counts; all results; or none)
- **Change or withdraw a vote** - Voters can update or retract their ballot while a round is open
- **Set aside a participant** - Tellers can set aside (and restore) a participant, withdrawing their ballot even mid-round
- **Round closing time** - Set a closing time; once it passes, vote changes lock ("closing soon") while voting stays open until the teller closes
- **Body size support** - Optional fixed body size for majority calculation (officer elections)
- **Invite by link or QR code** - Copy the invite link, or show a full-screen QR code to scan from a phone or projector
- **Mobile-friendly** - Responsive design works on any device

Not yet shipped: ending an election and optional Google sign-in — see [Planned](#planned).

## Quick Start

### Prerequisites
- Node.js 26 LTS (see `.nvmrc`; `nvm use` will pick it up)
- pnpm 10+

### Development

```bash
# Install dependencies
pnpm install

# Run development servers (client + server)
pnpm dev
```

The client runs on `http://localhost:5173` and proxies API requests to the server on port 3000.

### Production Build

```bash
# Build all packages
pnpm build

# Start production server
pnpm start
```

The server serves both the API and the built client on port 3000.

## Project Structure

```
packages/
├── client/     # React + Vite + Tailwind frontend
├── server/     # Express + tRPC + Drizzle backend
└── shared/     # Shared types and Zod schemas
```

## How It Works

### Two Election Modes
- **Officer election** - Elect officers (Chair, Secretary, etc.) from the assembly. Any participant who has joined can be voted for, and a majority is required: more than half of the body size if set, otherwise of the votes cast. Without a majority the result reads "Most votes" rather than "Elected", and the teller can start another round.
- **By-election (fill a vacancy)** - Voters choose from the **Eligible Members** list, which tellers manage: add, rename, or remove names, even while voting is open. Those with the most votes are elected, up to the number of vacancies, which you set when creating the election; each voter chooses that many names (or every name, if fewer are listed). No majority is needed. If a tie leaves a vacancy unfilled, the teller is offered a **re-vote** limited to the tied names. During and after a re-vote, a short summary on the Latest tab shows everyone elected so far and how many vacancies are still open, as far as the results have been shared.

### Creating an Election
1. Go to the home page
2. Choose the election type, then enter an election name and your name (you become the teller)
3. Share the 6-character code with participants

### Joining an Election
1. Go to `/e/[CODE]` or enter the code on the home page
2. Enter your name to join
3. Wait for the teller to start a voting round

### Voting Process
1. **Teller starts a round** - Names the office or vacancy being voted on
2. **Participants vote** - Select a name, or one for each vacancy (or abstain, if the election allows it); you can change or withdraw your vote while the round is open
3. **Teller ends voting** - Sees private results
4. **Teller discloses results** - Chooses what to share with participants

### Disclosure Options
- **Show those with the most votes, with count** - Shows who received the most votes and how many
- **Show who was elected only** - Shows who was elected, without vote counts (requires a majority)
- **Show all results** - Shows vote counts for everyone
- **Don't disclose** - Completes the round without sharing results

In a by-election the first two read **Show elected with count** and **Show elected only**, with no majority needed. If there is a tie, they include those tied.

### Long-Running Elections
For by-elections that stay open for days or weeks rather than a single meeting:
- **Closing time** - The teller can set (or extend) a closing time for a round. Once it passes, vote changes lock and a "closing soon" banner appears, but voting stays open until the teller ends it — votes not yet cast are still accepted.
- **Set aside / restore** - The teller can set aside a participant mid-round, withdrawing any ballot they've cast, and restore them later. Once restored, they can vote again.

Elections are deleted 30 days after they are created.

## Planned

These are designed but not yet in the app. [ROADMAP.md](ROADMAP.md) lists everything planned.

### End Election
When all rounds are finished, the teller ends the election; it becomes a read-only summary.

### Signing In with Google (optional)
Long elections often mean people return on a different device. "Continue with Google" will let a participant re-bind to their existing identity instead of creating a duplicate, and presence hints will help tellers spot duplicates. It's purely additive — joining by name with a shared link works exactly as before, and the feature stays hidden unless Google OAuth is configured:

| Variable | Description | Default |
|----------|-------------|---------|
| `GOOGLE_CLIENT_ID` | Google OAuth client ID (enables "Continue with Google") | - |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client secret | - |

When both are unset, the auth routes are disabled and the sign-in button is hidden — the app runs with zero OAuth setup. A one-time Google Cloud Console setup guide (`docs/google-oauth-setup.md`) will ship with the feature.

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | Server port | `3000` |
| `DATABASE_URL` | SQLite database path | `election.db` |
| `TURSO_DATABASE_URL` | Turso database URL (optional; used instead of SQLite when set) | - |
| `TURSO_AUTH_TOKEN` | Turso auth token | - |

## Deployment

### Docker

```bash
docker build -t officer-election .
docker run -p 3000:3000 officer-election
```

### Docker Compose

```bash
docker compose up
```

### Self-hosted deploy

A host can follow `main` from cron, using a dedicated clone that nobody edits (each run discards
local changes there):

```bash
git clone git@github.com:neolefty/officer-votes.git ~/deploy/officer-votes
```

```cron
*/5 * * * * cd $HOME/deploy/officer-votes && flock -n .git/deploy.lock sh -c 'git fetch -q origin main && git reset -q --hard origin/main && scripts/deploy.sh' >> $HOME/deploy-officer-votes.log 2>&1
```

The crontab line updates the clone, including `scripts/deploy.sh`, before running it. If a broken
`deploy.sh` lands on `main`, pushing a fix is enough to recover. The script does nothing when the
current commit is already deployed, and retries a failed deploy on the next run. To force a
redeploy, delete `.git/deployed-sha` in the clone.

### Google Cloud Run

The project includes `cloudbuild.yaml` for Cloud Build deployment. Push to trigger a build and deploy to Cloud Run.

## Tech Stack

- **Frontend**: React, Vite, Tailwind CSS, TanStack Query
- **Backend**: Express, tRPC, Drizzle ORM
- **Database**: SQLite, or optionally Turso
- **Real-time**: Server-Sent Events (SSE)

## License

MIT - see [LICENSE](LICENSE)
