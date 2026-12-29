# PrepX — backend

Express REST API with LowDB aspirant data and JSON question-bank files. No additional database is required.

## Run

```sh
npm ci
npm test
npm start
```

Default port: 5000. Configure persistent private absolute ASPIRANT_DB_DIR to enable aspirant accounts. QUESTION_BANK_DIR and QUESTION_RESOURCE_DIR can point to persistent question files and resources; defaults are server/data/json and server/data/resources.

## Phase 2 API security

- Public guest routes: GET /api/health, GET /api/question-bank, POST /api/question-bank/select.
- Admin-only POST /api/question-bank/import and POST /api/question-bank/import-bundled require Authorization: Bearer <QUESTION_BANK_ADMIN_TOKEN>. Set this secret only in the backend host environment. Generate it locally using `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Never put it in a VITE variable, browser bundle, URL, repository, or chat. Missing/invalid config returns 503; missing/wrong credentials returns 401. Aspirant tokens do not grant import privileges. Existing backup Basic authentication remains unchanged.
- Use HTTPS in production. To import, use an authorized API client with the secret in the Authorization header, and JSON payload {files:[{filename,questions}]} for uploaded imports. Bundled validation requires the same authorization. Existing public reads and local guest uploads remain available.
- CORS_ORIGINS: comma-separated permitted frontend origins. CORS is not authorization.
- TRUST_PROXY_HOPS: unset by default (uses socket IP). Set only to the verified number of trusted reverse proxy hops (1–5) if your host strips untrusted forwarded headers and direct access is blocked. Wrong proxy trust may bypass or unfairly share IP limits.
- Limits per minute per IP: general API 600, public question bank 120, admin import 20, backup 20, existing auth endpoints 5. Authenticated aspirant routes also 240/min per aspirant. Login and email request endpoints additionally 10/15 min per email and route. Limits are bounded in-memory, reset on restart, return 429 with Retry-After; use one writer process for LowDB.
- JSON body limits: 1 MB for aspirant and quiz selection, 15 MB for admin imports; selection at most 100 files and 10,000 questions. Import retains existing 20-file maximum. Malformed JSON, dangerous property names, excessive nesting, path separators, invalid question/metadata types and invalid selection counts are rejected. This is input validation, not HTML sanitization; frontend XSS hardening is a separate phase.
- Existing question-bank/backup formats and aspirant LowDB schema are unchanged.

## Secure aspirant sessions (Phase 3)

The new browser client uses a Secure, HttpOnly, SameSite=Strict cookie through its same-origin gateway and a non-secret session binding. Legacy sessions migrate by rotating the credential; the old credential is revoked when the new cookie is confirmed. Existing recovery identifiers remain stable. Older API clients can still use bearer sessions until they migrate or expire. Deploy backend before frontend; verify live HTTPS gateway and rate limiting. LowDB remains the only database.

## Phase 4 — data protection and recovery

Keep ASPIRANT_DB_DIR, QUESTION_BANK_DIR and QUESTION_RESOURCE_DIR on persistent storage; run a single writer process. Existing aspirants.json and question JSON formats remain unchanged. Startup rejects malformed, null, invalid-schema or unexpectedly missing aspirant databases instead of creating empty replacement data. Writes use private temporary files, fsync and atomic rename; unexpected on-disk changes block writes. Directory fsync is best-effort on unsupported filesystems.

Set BACKUP_ENCRYPTION_KEY to a secret 64-hex-character random key (generate offline with node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"). Store a secure separate copy of the key; never commit it. With the key configured, separate AES-256-GCM authenticated aspirant and question-bank snapshots run at startup and every 24 hours while the process runs. Without a valid key, no new automatic plaintext backups are written. ASPIRANT_AUTO_BACKUP=false or QUESTION_AUTO_BACKUP=false disables the corresponding schedule. BACKUP_KEEP defaults to 14 per kind (2–365). BACKUP_DIR optionally specifies a separate private absolute directory outside aspirant and question-bank roots, e.g. a mounted backup volume; otherwise use ASPIRANT_DB_DIR/backups. Configure BACKUP_DIR explicitly if there is no aspirant database. Rotation happens only after successful verified readback; old plaintext backups, unrecognized files and unverifiable/key-rotated archives are not deleted. Review them separately. Snapshot cap 128 MiB, expanded bank restore cap 512 MiB. Existing authenticated question-bank ZIP download remains unchanged and does not include private aspirant storage; that ZIP is not encrypted at rest.

Restore offline into a NEW directory (parent must exist), never directly over live data:

    node server/restoreBackup.js aspirants /absolute/aspirants-file.vnbak /absolute/new-aspirants
    node server/restoreBackup.js question-bank /absolute/question-bank-file.vnbak /absolute/new-bank

Verify restored records and files, stop the server, preserve old storage, then deliberately change ASPIRANT_DB_DIR or QUESTION_BANK_DIR / QUESTION_RESOURCE_DIR to the new location (new-bank/data/json and new-bank/data/resources). Aspirant restore preserves history, settings, users and progress but revokes sessions and one-time email tokens; users must log in again. Local pending client records tied to old sessions may need separate recovery. Aspirant and question-bank backups are independent snapshots, not one cross-store transaction. Keep a separate encrypted offsite copy and key escrow; configuring a local folder does not automatically upload it. Never delete the original until restore is verified. Automatic backups require a running process and correct persistent hosting configuration.

## Phase 5 — LowDB optimization

Production auth reads now fetch only the matching session/user or requested user collections, rather than cloning every aspirant's data. Email and device indexes are lazily rebuilt from committed snapshots after writes. Returned data remains detached; successful writes reuse the validated JSON round-trip as the committed copy, avoiding an extra whole-database clone. Transactions remain serialized, with full-file integrity verification, atomic replacement, rollback and encrypted backups intact. The JSON schema is unchanged; LowDB still rewrites the whole file for each transaction. This is not a multi-writer database.

Question bank caches parsed validated JSON, stable question IDs, difficulty buckets and per-file ID maps. Default cache bounds: 128 files, 16 MiB of source JSON and 25,000 questions (actual heap overhead is higher). Every lookup checks directory entries and file stat identity (inode, device, size, mtime, ctime), invalidates replaced/removed files, and never caches images; imported files invalidate immediately. Oversized files are served uncached. Duplicate IDs across banks remain ambiguous. Public read API shapes are unchanged; no new database, dependency or hosting variable is required. Manual changes should be atomic and only made while server stopped; stat checks are not a cryptographic integrity guarantee against a malicious filesystem administrator.

Run npm run benchmark for synthetic, reproducible full-snapshot vs scoped reads and uncached vs warm question lookup measurements. Results depend on machine, dataset and filesystem; no live-server latency guarantee.

## Phase 6 — API optimization

Public question-bank listing uses a weak content ETag with mandatory revalidation (no stale TTL). Public listing and selection JSON negotiate gzip/Brotli above 1 KiB with bounded compression concurrency. Private auth, health, backup and import responses remain no-store; private responses deliberately do not use application compression. No shared cache contains aspirant records. CORS and authorization remain unchanged. GET /api/auth/study retains the original full response by default; view=summary supports offset/limit (1–100) and a snapshot digest that rejects changes between pages; it excludes per-question answer arrays and retains analytics fields. view=active returns only incomplete records. Bookmarks and wrong questions have stable ordering and optional snapshot checks. Old clients using valid offsets/limits still work; malformed or out-of-range limits now return 400. Header/body receive timeouts: 15/60 s. Gateway/browser timeouts do not cancel committed server mutations; do not automatically retry writes. Benchmark: npm run benchmark:api uses loopback HTTP and synthetic public/aspirant data, not production load.

## Phase 8 — quiz image performance

Original image resources and response schema are unchanged. A bounded per-bank-service LRU caches base64 image strings (8 MiB estimated UTF-16 string storage, 128 entries); inode/size/mtime/ctime checks invalidate replaced files; missing and unsafe files are not cached. Exact file extension takes priority over same-stem fallback. Imports clear image cache. No image transcoding occurs on the server; browser optimization is separate. Run npm run benchmark:quiz for synthetic 5,000-question selection and 24 image resources. Fixture bytes are synthetic, not actual decoded pictures; timing depends on filesystem and hardware.

## Phase 9 — offline sync protocol

Practice progress accepts an optional mutationId. Identical retry of the last committed operation at the preceding version returns the same acknowledgement without incrementing the version or applying answers twice; reuse with different data and stale writes from another device remain conflicts. Legacy clients retain strict version checking. GET /api/auth/practice-status/:attemptId is an authenticated, no-store, per-aspirant lookup of a practice progress or completed record, with no mock answer keys. Completion remains idempotent by attempt ID. LowDB schema version is unchanged; mutation metadata is stored in the existing progress record. Mock timers, deadlines, pause and switch behavior are not changed; offline clients cannot replay timed mock actions.

## Phase 10 — advanced testing

Run npm run test:coverage on Node 22 for the entire backend regression suite with LCOV and terminal coverage. Advanced tests use temporary LowDB and question-bank directories, real Express HTTP, 24 simultaneous authenticated aspirant lifecycles (six requests each), replayed writes, shuffled scoring, 80 queued database transactions (8 intentional rollbacks), encrypted restore, section switching/expiry/pause, and isolation. Timing results (p50/p95/p99) are loopback synthetic measurements, not a production capacity guarantee. No production database or live endpoints are used. Coverage is reported, not a claim of exhaustive code-path testing. Practice completion rejects an attempt that belongs to a completed mock instead of returning the mock record.

## Phase 11 — monitoring

GET /api/admin/monitor is read-only and requires a separate server-only MONITOR_ADMIN_TOKEN (32–128 URL-safe characters, different from QUESTION_BANK_ADMIN_TOKEN); use Authorization: Bearer <token> over HTTPS. No aspirant token, cookie, import token or query parameter grants access. Missing/invalid configuration fails closed. Endpoint is no-store and independently rate limited. Existing public /api/health response remains unchanged. JSON logs contain fixed route labels, generated request IDs, status and elapsed time; no raw paths, query strings, user IDs, bodies, headers, credentials, IPs, file names or error stack/messages. Default logs errors/slow/aborted requests; MONITOR_LOG_ALL=true enables every API request. The gateway forwards valid backend request IDs only. No database or persistent telemetry store is added. Metrics are per-process, reset on restart, and use current plus previous four UTC minute buckets; p95 is histogram upper bound, CPU percentage relative to one core (can exceed 100). Database health is a serialized read-only integrity check against the committed file hash, sampled periodically; do not treat it as a restore test. Backup statuses represent scheduled encrypted backup runs observed in this process, not historical disk inventory; success follows authenticated readback. Unconfigured/disabled backups are explicit. Alerts emit structured stdout JSON on threshold crossing, repeat after cooldown, and log recovery; no email/webhook/pager is provisioned. Configure host log retention/alert delivery separately. Defaults: MONITOR_SLOW_MS=1000, MONITOR_P95_MS=1000, MONITOR_ERROR_PCT=5, MONITOR_MIN_REQUESTS=20, MONITOR_RSS_MIB=512, MONITOR_CPU_PCT=90, MONITOR_BACKUP_MAX_AGE_HOURS=26, MONITOR_INTERVAL_SECONDS=60, MONITOR_ALERT_COOLDOWN_SECONDS=300. Invalid numeric settings fail startup explicitly. No external health probes or production monitoring account created.

## Phase 12 — production preflight

Opt in only after configuring persistent storage: VN_REQUIRE_PRODUCTION=true, VN_RELEASE_SHA=<full deployed Git SHA>, ASPIRANT_DB_DIR, QUESTION_BANK_DIR, QUESTION_RESOURCE_DIR, BACKUP_DIR (absolute existing persistent paths), BACKUP_ENCRYPTION_KEY, QUESTION_BANK_ADMIN_TOKEN, MONITOR_ADMIN_TOKEN, CORS_ORIGINS. Set distinct secrets server-side. Run npm run validate:production on the host before deployment. Strict startup refuses missing/corrupt aspirants.json, empty/invalid question bank and overlapping private paths. It never creates an empty replacement aspirant DB. Existing non-strict deployments retain compatibility. Public GET /api/ready returns only ok and release; in strict mode waits for current database health and both verified encrypted backup runs. Existing /api/health is unchanged. Readiness is sampled, not a proof of offsite backup, host persistence or full application health. Avoid simultaneous LowDB writers during rollout. Do not automatically restore data when code rolls back. Existing data formats unchanged. Production high/critical dependency audit now fails CI. See deployment runbook on the frontend branch for host gates and rollback.

Readiness intentionally returns 503 when strict mode is not enabled, so an ordinary liveness response cannot be mistaken for verified production readiness. The startup integration test launches the actual server with isolated persistent directories, waits for verified encrypted backups and restores both archives into new paths.

### PrepX rebranding
Public email subjects and authentication realm labels use `server/brand.js`. The LowDB schema, stored data, cookie/session configuration, backup archive contents and legacy backup filename remain compatible. Do not change `ASPIRANT_APP_URL` or CORS configuration until the intended HTTPS frontend subdomain is confirmed and ready.

### Aspirant terminology migration
New configuration uses `ASPIRANT_DB_DIR`, `ASPIRANT_AUTO_BACKUP`, `ASPIRANT_MAIL_API_KEY`, `ASPIRANT_MAIL_FROM` and `ASPIRANT_APP_URL`. Existing `STUDENT_*` variables are backward-compatible aliases; conflicting values fail closed. New databases use `aspirants.json`; an existing `students.json` continues in place, with its original marker and all records intact. New backup files use `aspirants`; legacy encrypted `students` archives remain restorable. Account API URLs under `/api/auth/*` and database collections are unchanged. No live database file is renamed automatically.

### PrepX frontend domain (Voroa)
Set the deployment environment variable `CORS_ORIGINS=https://prepx.vidyaneer.com` (exact HTTPS origin, no trailing slash). During a planned migration only, add the actual old frontend origin separated by a comma, then remove it when no longer needed. Set `ASPIRANT_APP_URL=https://prepx.vidyaneer.com` for new verification/password-reset links; on legacy backend releases use `STUDENT_APP_URL` instead, or keep both values identical during migration. The API host remains `https://vidyaneer.onvoroa.com`. Never use a wildcard. The allowlist is deployment configuration; editing this README does not update Voroa.

### Independent question and option shuffling
In `POST /api/question-bank/select`, each file selection can include a boolean `shuffleQuestions`. False retains source order for the selected subset, true reorders within that file only. Difficulty-based selection still samples the requested counts without replacement. If omitted, legacy selection behavior is preserved. Option shuffling is handled separately by the frontend with canonical answer mappings. Practice and mock configuration accept optional shuffle flags; legacy stored attempts are unchanged. Deploy the new backend before the new frontend.

## PrepX storage migration

Use a private persistent mount for production. For the existing temporary layout the target settings are:

```env
ASPIRANT_DB_DIR=/tmp/prepx-aspirants
BACKUP_DIR=/tmp/prepx-backups
```

Before redeploying, preserve a verified independent copy of the existing database, archives and recovery key. A fresh container may lose all of /tmp. Run the script on the original storage with the old settings, before changing paths. Preview with `node scripts/migratePrepX.mjs /tmp`. Check the account and archive counts against the source. Stop all writers while keeping the storage mounted, then run `node scripts/migratePrepX.mjs /tmp --apply-offline`. Use the actual parent directory in place of /tmp if different.

The command copies to new private folders and verifies bytes. It preserves original files and archive names. If it fails, keep the old configuration and inspect any partial destination. Do not switch to empty storage. After verification replace the old DB variable, set BACKUP_DIR, retain the encryption key and verify login, history and backup recovery before reopening writes. For rollback before new writes, restore the original settings. After new writes reconcile the latest database before rolling back.

## Railway persistent storage

Use one replica and mount a private volume at /app/server/data. Run npm run build before mounting so prepx-seed contains the packaged json and resources directories. Enable PREPX_VOLUME_ENABLED=true and point ASPIRANT_DB_DIR, BACKUP_DIR, QUESTION_BANK_DIR and QUESTION_RESOURCE_DIR at the aspirants, backups, json and resources children respectively. The server checks RAILWAY_VOLUME_MOUNT_PATH before writing. Only json and resources are archived in the question ZIP. Encrypted archives go to backups/aspirants and backups/question-bank.

On first startup with empty storage, non-strict mode can initialize LowDB. Restore any existing data before directing users to a replacement volume. A seed manifest tracks bundled content so later deployments refresh unmodified files and retain local edits. Keep the manifest with the data. A missing database after initialization blocks startup. Maintain separate off-volume backups and secure the encryption key separately.
