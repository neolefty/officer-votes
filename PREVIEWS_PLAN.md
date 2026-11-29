# Shared PR previews across projects

**Goal:** every open PR on any of Bill's participating repos gets a live,
key-gated test instance on calcite at
`https://<project>-pr-<n>.preview.beechersoftware.com`, using one reconciler
and one wildcard DNS record. How the reconciler works: `scripts/preview/README.md`.

Projects: **officer-votes**, **pomodorogue**, **generals-royale**.

## Decisions

- **Domain:** `preview.beechersoftware.com` (Bill's personal AWS account),
  replacing the earlier per-project `preview.wlbahai.org` plan, which was never
  installed.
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
- **Port windows:** officer-votes 4000, pomodorogue 5000, generals-royale 6000.

## Status (2026-11-28)

| Step | State |
|---|---|
| Route 53: `*.preview.beechersoftware.com CNAME home.beechersoftware.com` (TTL 300, zone `Z3QDIS7MKNR60Z`) | **Done**, resolves to 172.87.22.70 |
| Reconciler: hostname from config `host_template` instead of `pr-{n}.{domain}` | **Done**, officer-votes branch `preview/shared-domain` |
| Configs: `config.{officer-votes,pomodorogue,generals-royale}.json` | **Done**, same branch |
| pomodorogue: `Dockerfile` + `.dockerignore` (pnpm build → `caddy file-server` on :8080) | **Done**, built and smoke-tested locally; branch `preview/dockerfile`, local only |
| generals-royale: `Dockerfile` + `.dockerignore`; client connects to its own origin outside dev; server serves `STATIC_DIR` if set | **Done**, built and smoke-tested locally (page + socket.io handshake); branch `preview/dockerfile` off `origin/main`, local only |
| Push branches / merge | officer-votes: PR #7. Dockerfile branches in the other two: local only, pending |
| Host install: `sudo bash setup-root.sh <project>` on calcite | **officer-votes done** (2026-11-28); pomodorogue and generals-royale wait for their Dockerfile PRs to merge, since pomodorogue's open PRs #3/#4 have no Dockerfile and would just report build failures |
| End-to-end check | **officer-votes done**: PRs #7 and #8 deployed within seconds, valid HTTPS certs, 401 without key, 200 with keyed link, sticky comment posted. Other two pending |

## Remaining steps

1. Merge `preview/shared-domain` in officer-votes, and the `preview/dockerfile`
   branches in pomodorogue and generals-royale. The two Dockerfile branches
   don't depend on the host being set up.
2. On calcite: update the checkout or staged copy of `scripts/preview/`
   (refreshed 2026-11-28 from this branch; the old wlbahai copy is kept in
   `~/pr-preview-setup.old-wlbahai`), then run, once per project:
   ```sh
   sudo bash setup-root.sh officer-votes
   sudo bash setup-root.sh pomodorogue
   sudo bash setup-root.sh generals-royale
   ```
   Each run installs the shared reconciler and units (idempotent), creates
   `/etc/pr-preview/<project>.json` with its own key, and enables
   `pr-preview@<project>.timer`.
3. Check that `gh` on calcite (as bbaker) can read PRs and comment on all three
   repos.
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
  each container gets 1 CPU. Revisit if calcite gets tight (it also runs a large
  self-hosted Sentry that may be decommissioned).
- **Later:** move `scripts/preview/` into its own repo once a fourth project
  joins, or sooner if editing configs for other projects inside officer-votes
  becomes awkward.
