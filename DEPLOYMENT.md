# Production release and recovery runbook

## Release gates
1. Run both development branch regressions and inspect audit, coverage and benchmarks.
2. Verify persistent mount configuration, one backend writer, secrets and backup key escrow. Run backend npm run validate:production. Keep a verified offsite encrypted copy. Strict startup is opt-in; do not enable it until validation succeeds.
3. Deploy backend first, set VN_RELEASE_SHA to the exact deployed server commit, check HTTPS /api/health and /api/ready. Configure host readiness gate and stop old writer before new writer starts. Do not create a second writer to the same file.
4. Build frontend with npm run build (includes release.json and SHA-256 asset manifest). Cloudflare Pages must enable Functions, use main and dist. Configure backend origin and CSP. Use host deployment checks before switching traffic.
5. Run Production deployment verification workflow with exact main and server SHAs and repository vars VN_FRONTEND_ORIGIN, VN_BACKEND_ORIGIN. It performs read-only HTTPS checks of release identity, hashed assets, security headers, auth denial and question bank. Failure blocks release acceptance, not an externally configured auto-deploy. No credentials are required for this public smoke.
6. Production release tree gate runs on main/server push and requires a successful development CI run with identical Git tree. It cannot stop Git-integrated host deploys on its own. Configure host approval or disable automatic production promotion until validated. No deployment webhook or hosting credentials are stored.

## GitHub protection (owner configuration required)
Settings > Branches / Rulesets: protect main and server, block force pushes and deletions, require PRs and successful release checks before merge, restrict direct pushes, include administrators where practical. Require approval only if a second reviewer is available. Preserve v1 branches as read-only checkpoints. Existing sync commits preserve history; after enabling protections use reviewed PRs and adapt the release-tree check to the PR merge candidate (the provided push gate is post-push). Do not claim enforcement until GitHub settings verify it.

## Rollback (code only)
Choose a prior successful compatible deployment, verify its CI and data format. Pause writes/maintenance as necessary, keep persistent paths and current backups. For a local clean checkout at the expected production head, run node scripts/rollbackPlan.mjs main <current-full-sha> <verified-good-sha> plan (or server). Use prepare only to create an exact-tree local candidate commit with the current head as parent; it never pushes. For server, copy the reviewed helper from the frontend repository into a separate operator location, not the working tree. Review and promote via approved branch/host procedure; never force-push. Cloudflare dashboard rollback selects a known successful production deployment. Backend rollback uses host-supported revision redeploy with a single writer. Recheck expected release IDs and health; do not restore database automatically. Phase 12 release manifest and readiness are absent in earlier releases, so legacy rollback needs the old version's health and manual verification.

## Disaster recovery
Stop writes; preserve damaged storage and key. Restore aspirant and question-bank archives into separate NEW paths with server/restoreBackup.js. Verify restored data and question IDs, run tests and check backup authentication. Aspirant restore revokes sessions and email reset tokens; assess pending offline sessions separately. Do not overwrite live data; change mount/env only after operator review, then restart one writer. Recovery point depends on actual latest verified backups; no guaranteed recovery time. Keep offsite backup and key separate; rehearsal CI only covers synthetic archives.

## Acceptance gaps
Live hosting settings, deployment revision, secret configuration, TLS routing, persistent mounts, offsite backup, mail delivery, and external alert destination need operator verification. Full penetration testing and actual production capacity are not certified.

## PrepX domain and shuffle rollout
Frontend origin: `https://prepx.vidyaneer.com`. Keep the API origin and same-origin authentication gateway pointed at `https://prepx-production-26467cec.up.railway.app`. On Railway set `CORS_ORIGINS=https://prepx.vidyaneer.com`, and `ASPIRANT_APP_URL=https://prepx.vidyaneer.com`. Deploy the compatible backend before the frontend's independent question/option shuffle controls. Old browser data is origin-scoped, so local-only data should be exported/synced before retiring the old domain.

For the new Railway hostname, update any Cloudflare Pages `VITE_API_BASE_URL` and `AUTH_API_ORIGIN` overrides to `https://prepx-production-26467cec.up.railway.app` and redeploy. Set the GitHub deployment verification variable `VN_BACKEND_ORIGIN` to the same origin. Verify `/api/health` on the backend, live question-bank access and the same-origin `/api/auth/*` gateway. Existing accounts require a separate database transfer when changing hosts.
