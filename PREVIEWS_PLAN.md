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
  its own directory). It moves to the home repo after the rollout; see the notes below.
- **Port windows:** officer-votes 4000, pomodorogue 15000, generals-royale 16000
  (5000s and 6000s would collide with Postgres 5432, Redis 6379 and X11).

## Status (2026-12-25)

| Step | State |
|---|---|
| Wildcard DNS, shared reconciler, per-project configs | **Done** |
| officer-votes | **Live**; the installed reconciler matches `main` |
| pomodorogue: `Dockerfile` | In review: neolefty/pomodorogue#5 |
| generals-royale: `Dockerfile`, same-origin socket, `STATIC_DIR` | In review: neolefty/generals-royale#34 |
| pomodorogue and generals-royale host installs | Not done |

## Remaining steps

1. Merge pomodorogue#5, then merge `main` into its open PRs #3 and #4 **before** installing:
   without a `Dockerfile` they would get "build failed" comments. Leave generals-royale#34
   open, so that it previews itself once installed.
2. Install on calcite (needs sudo), from its repo checkout rather than the stale
   `~/pr-preview-setup/` copy:
   ```sh
   cd ~/source/officer-votes && git switch main && git pull
   sudo bash scripts/preview/setup-root.sh generals-royale
   sudo bash scripts/preview/setup-root.sh pomodorogue
   ```
   Either run also installs the current reconciler for every project.
3. Check each project: `journalctl -u pr-preview@<project>` shows "live at …" within ~3 min,
   the PR gets its sticky comment, the bare URL returns 401 and the keyed link returns 200.
4. Merge generals-royale#34 and check that its preview is torn down.
5. Delete `~/pr-preview-setup/` and `~/pr-preview-setup.old-wlbahai/` on calcite.

## Link and gate follow-ups

From the review of PR #17. None can affect a real election: production is not under
`beechersoftware.com`, so it never receives a preview's `pp` cookie.

- `getCopyUrl` (`packages/client/src/components/inviteLink.ts`): add the key only on
  `.preview.beechersoftware.com` hosts, passing the hostname in so it stays pure. If several
  `pp` cookies disagree, copy the plain link.
- In the lobby on a preview, say that Copy adds the key, since the link shown lacks it.

## Notes and open questions

- **generals-royale** keeps one game in server memory. Each PR preview is its
  own independent game server, which suits testing. Its client still has the
  default Vite `<title>`; that's cosmetic.
- **Fork PRs** are never deployed. All three repos are under `neolefty`, so this
  only matters if outside contributors appear.
- **Resource caps:** officer-votes 1g, pomodorogue 256m, generals-royale 512m;
  each container gets 1 CPU. Revisit if calcite gets tight.
- **After the rollout:** move `scripts/preview/` to the home repo
  (`neolefty/home`). That repo is private, so calcite needs access to a clone of
  it for installs. Move the unit tests and their CI step
  (`.github/workflows/test.yml`) too, and update the links in `AGENTS.md`.
