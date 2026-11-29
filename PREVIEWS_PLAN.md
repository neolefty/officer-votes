# Shared PR previews across projects

**Goal:** every open PR on any of Bill's participating repos gets a live,
key-gated test instance on calcite at
`https://<project>-pr-<n>.preview.beechersoftware.com`, using one reconciler
and one wildcard DNS record. How the reconciler works: `scripts/preview/README.md`.

Projects: **officer-votes**, **pomodorogue**, **generals-royale**.

## Decisions

- **Domain:** `preview.beechersoftware.com`, replacing the earlier per-project
  `preview.wlbahai.org` plan, which was never installed.
- **Hostname shape:** `<project>-pr-<n>` as a *single* DNS label, so one wildcard
  (`*.preview…`) covers every project. Nested `pr-<n>.<project>.preview…` would
  need a wildcard record per project.
- **DNS:** a wildcard CNAME to `home.beechersoftware.com`, not an A record, so a
  home IP change means updating one record.
- **Uniform container contract:** each project has a root `Dockerfile` that
  serves the whole app on port 8080. No special static-site mode in the
  reconciler; pomodorogue's static build is served by a tiny Caddy container.
- **Tooling stays in `officer-votes/scripts/preview/` for now**, with every
  project's `config.<project>.json` there (`setup-root.sh` reads configs from
  its own directory). Moving it to its own repo is optional later.
- **Port windows:** officer-votes 4000, pomodorogue 15000, generals-royale 16000
  (5000s and 6000s would collide with Postgres 5432, Redis 6379 and X11).

## Status (2026-11-29)

| Step | State |
|---|---|
| DNS: `*.preview.beechersoftware.com CNAME home.beechersoftware.com` | **Done** |
| Reconciler: hostname from config `host_template`; per-project configs | **Done**, merged to officer-votes `main` (PR #7) |
| officer-votes host install (`sudo bash setup-root.sh officer-votes`) | **Done** (2026-11-28) |
| officer-votes end-to-end check | **Done**: PRs #7 and #8 deployed within seconds, valid HTTPS certs, 401 without key, 200 with keyed link, sticky comment posted |
| pomodorogue: `Dockerfile` + `.dockerignore` (pnpm build → `caddy file-server` on :8080) | Built and smoke-tested locally; branch `preview/dockerfile`, not pushed |
| generals-royale: `Dockerfile` + `.dockerignore`; client connects to its own origin outside dev; server serves `STATIC_DIR` if set | Built and smoke-tested locally (page + socket.io handshake); branch `preview/dockerfile` off `origin/main`, not pushed |
| pomodorogue and generals-royale host installs | Waiting for their Dockerfile PRs to merge, since pomodorogue's open PRs #3/#4 have no Dockerfile and would just report build failures |

## Remaining steps

1. Push and merge the `preview/dockerfile` branches in pomodorogue and
   generals-royale. They don't depend on the host being set up.
2. On calcite: refresh the staged copy of `scripts/preview/` from officer-votes
   `main`, then run:
   ```sh
   sudo bash setup-root.sh pomodorogue
   sudo bash setup-root.sh generals-royale
   ```
   Each run reinstalls the shared reconciler and units (idempotent), creates
   `/etc/pr-preview/<project>.json` with its own key, and enables
   `pr-preview@<project>.timer`. Re-running it for officer-votes is harmless
   (it keeps the existing config, migrating an old `domain` key if present),
   and is how reconciler updates get installed.
3. Check that `gh` on calcite can read PRs and comment on both repos.
4. Open a trivial PR on each repo. Within ~3 min the sticky comment should
   carry a working link. The first request per hostname takes a few seconds
   while Caddy gets the certificate.

## Notes and open questions

- **generals-royale** keeps one game in server memory. Each PR preview is its
  own independent game server, which suits testing. Its client still has the
  default Vite `<title>`; that's cosmetic.
- **Fork PRs** are never deployed. All three repos are under `neolefty`, so this
  only matters if outside contributors appear.
- **Resource caps:** officer-votes 1g, pomodorogue 256m, generals-royale 512m;
  each container gets 1 CPU. Revisit if calcite gets tight.
- **Later:** move `scripts/preview/` into its own repo once a fourth project
  joins, or sooner if editing configs for other projects inside officer-votes
  becomes awkward.
