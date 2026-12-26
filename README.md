# Vidya Neer — backend

Express REST API with LowDB student data and JSON question-bank files. No additional database is required.

## Run

```sh
npm ci
npm test
npm start
```

Default port: 5000. Configure persistent private absolute STUDENT_DB_DIR to enable student accounts. QUESTION_BANK_DIR and QUESTION_RESOURCE_DIR can point to persistent question files and resources; defaults are server/data/json and server/data/resources.

## Phase 2 API security

- Public guest routes: GET /api/health, GET /api/question-bank, POST /api/question-bank/select.
- Admin-only POST /api/question-bank/import and POST /api/question-bank/import-bundled require Authorization: Bearer <QUESTION_BANK_ADMIN_TOKEN>. Set this secret only in the backend host environment. Generate it locally using `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Never put it in a VITE variable, browser bundle, URL, repository, or chat. Missing/invalid config returns 503; missing/wrong credentials returns 401. Student tokens do not grant import privileges. Existing backup Basic authentication remains unchanged.
- Use HTTPS in production. To import, use an authorized API client with the secret in the Authorization header, and JSON payload {files:[{filename,questions}]} for uploaded imports. Bundled validation requires the same authorization. Existing public reads and local guest uploads remain available.
- CORS_ORIGINS: comma-separated permitted frontend origins. CORS is not authorization.
- TRUST_PROXY_HOPS: unset by default (uses socket IP). Set only to the verified number of trusted reverse proxy hops (1–5) if your host strips untrusted forwarded headers and direct access is blocked. Wrong proxy trust may bypass or unfairly share IP limits.
- Limits per minute per IP: general API 600, public question bank 120, admin import 20, backup 20, existing auth endpoints 5. Authenticated student routes also 240/min per student. Login and email request endpoints additionally 10/15 min per email and route. Limits are bounded in-memory, reset on restart, return 429 with Retry-After; use one writer process for LowDB.
- JSON body limits: 1 MB for student and quiz selection, 15 MB for admin imports; selection at most 100 files and 10,000 questions. Import retains existing 20-file maximum. Malformed JSON, dangerous property names, excessive nesting, path separators, invalid question/metadata types and invalid selection counts are rejected. This is input validation, not HTML sanitization; frontend XSS hardening is a separate phase.
- Existing question-bank/backup formats and student LowDB schema are unchanged.

## Secure student sessions (Phase 3)

The new browser client uses a Secure, HttpOnly, SameSite=Strict cookie through its same-origin gateway and a non-secret session binding. Legacy sessions migrate by rotating the credential; the old credential is revoked when the new cookie is confirmed. Existing recovery identifiers remain stable. Older API clients can still use bearer sessions until they migrate or expire. Deploy backend before frontend; verify live HTTPS gateway and rate limiting. LowDB remains the only database.
