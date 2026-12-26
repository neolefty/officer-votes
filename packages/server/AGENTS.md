# packages/server

Express + tRPC + Drizzle, with SSE for real-time. Routers in `src/routers/`, auth tiers in
`src/trpc.ts`, schema in `src/db/schema.ts`, hand-rolled migrations in `src/db/migrations.ts`
(`runMigrations`; `migrate.ts` is just its CLI wrapper),
real-time in `src/sse.ts`.

## Conventions

- Every tRPC procedure must use the correct auth tier: `publicProcedure`, `authedProcedure`
  (any participant), or `tellerProcedure` (teller-only). State-changing election/round mutations
  are almost always teller-only.
- The DB runs on `better-sqlite3` in dev and in the current deployment; libsql/Turso is optional
  (`TURSO_DATABASE_URL`). Migrations must be additive and work on both drivers; update
  `migrations.ts` for every schema change.
- SSE payloads go to every participant — they may contain only non-sensitive, already-disclosable
  data.
- Error messages reach users: write them in the "UI vocabulary" of the root `AGENTS.md`
  (e.g. "This person is no longer eligible", not "candidate").

## Review guidelines

- **P0:** any response or `sseManager.broadcast` payload that exposes `votes.participantId`, the
  ballot→voter linkage, or undisclosed tallies/results. That link is written only while a round is
  `voting` and must be nulled at `closeVoting`; flag any path that persists or leaks it.
- **P1:** a state-changing procedure on the wrong auth tier (e.g. a teller action reachable via
  `authedProcedure`).
- **P1:** schema changes not mirrored in `migrations.ts`, or migrations that aren't additive / break
  on one of the two drivers.
- **P1:** disclosure logic that returns more than the chosen `disclosureLevel` permits (e.g.
  counts leaking under `top_no_count`), or that allows `top_no_count` on an officer round without
  a majority. By-elections support `top_no_count` by design.
