# PrepX — Frontend (`main`)

This branch contains the React/Vite quiz interface. The Express question-bank
API is kept separately on the `server` branch.

## Run

```sh
npm install
npm run dev
```

The frontend runs on port `5000`. To create a production build, use
`npm run build`; use `npm run preview` to preview that build.

The Vite development and preview servers proxy /api to https://prepx-production-26467cec.up.railway.app. Replit starts only the frontend; the backend remains on the server branch and is deployed separately.

For static-only hosting, configure a same-origin /api reverse proxy to the same backend. The Vite proxy requires a running Vite server. Verify the remote /api/health endpoint before deployment.

## V1 baseline checkpoint

The existing quiz system is the V1 scope. Preserve its current functionality. The ten approved aspirant-account pages and personal LowDB synchronization are deferred to V2.

This checkpoint records the existing source baseline only; production build, regression testing, deployment verification and persistent-storage checks remain pending. It is not a verified stable release.

## Phase 3 security deployment

Deploy backend cookie support before frontend. Cloudflare Pages must build this repository with `functions/api/auth/[[path]].js` enabled; auth calls now go through same-origin `/api/auth/*`. `AUTH_API_ORIGIN` is optional server-side Pages variable (default https://prepx-production-26467cec.up.railway.app). Public question bank continues using VITE_API_BASE_URL; if customized, add its exact origin to `public/_headers` CSP connect-src. HTTPS required; Secure, HttpOnly, SameSite=Strict cookie contains session credential; browser storage holds only non-secret session ID. Legacy sessions upgrade on startup while online; prior local quiz fingerprint is preserved. Old clients remain bearer-compatible until their sessions upgrade or expire. No database migration needed. Proxy deployment and hosting rate-limit behavior require live verification. Third-party scripts removed; KaTeX remains local. Rich question HTML is reconstructed with a tag/attribute/CSS allowlist; scripts, forms, event handlers and external image URLs are removed. Local data images and common formatting remain supported.

For production hosting, verify backend sees distinct trusted client IPs through the Pages gateway before broad rollout; never enable arbitrary forwarded-IP trust. If a gateway/host shares a socket IP, Phase 2 per-IP limits may throttle unrelated aspirants. The gateway is intentionally same-origin only; direct old-client API remains available during transition. Current legacy session migration is best-effort on online app startup; if offline, reopen online before cloud sync. CSP allows existing inline styles, not inline scripts. No remote arbitrary image links are permitted.

## Phase 6 API performance

Public bank metadata GET requests share only concurrent work and use browser HTTP revalidation; selection remains a fresh POST. Aspirant GETs coalesce only concurrently for the same session and path; responses are cloned and the registry clears on mutations or session change. No persistent private response cache. History pages request 100 lightweight records at a time with snapshot consistency, while full results and recovery remain unchanged. Existing screens still assemble all pages to preserve search, totals and filters. Saved question pages use snapshot-aware pagination. Browser auth timeout 15 s; upstream Pages gateway 12 s; public metadata 20 s and selection 30 s. A timed-out mutation may have committed; existing recovery behavior remains authoritative. Deploy backend first; older backend full study responses are accepted.

## Phase 7 — UI/UX feedback

Reusable accessible loading skeletons, empty states and explicit load retry actions are applied to aspirant/guest question libraries, account views, history, dashboard, analysis, revision and saved question lists. Existing successful layouts, navigation, exam dropdown and quiz controls remain intact. Retry actions reload data only (existing history recovery remains unchanged); no automatic retry of quiz actions. Reduced-motion preference disables new shimmer and selected hub transitions. Narrow mobile layout tweaks and keyboard focus styles are scoped to hub pages. Profile fetches are guarded by the current session and route; failures distinguish from empty states. No backend or schema change is required.

## Phase 8 quiz rendering

Question and result markup is memoized and sanitized at the rendered-text level. Image references use per-bank indexes; result pages no longer embed base64 in every question before display. Native lazy loading and async decoding apply to sanitized images. Visible JPEG photos above 32 KiB may be converted to same-dimension WebP at quality 0.95 if at least 10% smaller, decoding succeeds and pixel budget (4 MP) is respected. This is browser-only, lossy photo optimization; PNG/GIF/SVG/WebP images and originals remain unchanged. Original image is used if conversion is unavailable, larger, fails or exceeds bounds. Variants are limited to 24 entries/4 MiB estimated string memory. No network payload savings claimed for this client-side conversion. Navigator dots are memoized and status counts cached; no changes to sectional timer, scoring, drawing or persistence. Large quizzes still retain the original data and complete navigator in memory, avoiding a disruptive pagination design change.

## Phase 9 — offline recovery

Pending practice records retain both the newest desired snapshot and an exact in-flight operation with mutation ID. Acknowledgement updates the local attempt version and removes the journal in one IndexedDB transaction. Completion records remain pending until the matching cloud history record is confirmed. Shared recovery runs on online events and every 30 seconds outside an exam; writes are serialized per session and attempt (Web Locks where available, otherwise same-context queue). Conflicts are not automatically merged: explicit cloud-copy selection archives local pending answers. Only the original session can replay its local queue; signing in under a new session does not transfer records. Timed mock actions are not replayed offline; server deadlines and section locks remain authoritative. The current locally saved account practice may be resumed from the Resume page. Local browser data can still be lost if the browser clears storage, and offline reopening requires the existing PWA shell cache. No new backend database or schema migration.

Browser regression exercises a real IndexedDB offline answer and submission followed by reconnection; server requests in this browser test are mocked. Multi-device and durable acknowledgement are tested separately against LowDB. Offline full reload depends on PWA cache availability and is not guaranteed on first visit. Existing local practice recovery works after the shell is available.

## Phase 10 — real integration and coverage

The normal visual suite is retained. The CI workflow additionally checks out a pinned backend commit and builds a separate local integration bundle. tests/realBackendE2E.mjs runs on loopback HTTPS with the actual Pages gateway, Express and isolated LowDB. It exercises guest access, registration, secure cookies, shuffled scoring, offline answer persistence, lost completion acknowledgement, history, cross-account isolation and logout. The hosting adapter is test-only, not a deployment change. Browser-generated JavaScript execution range coverage is written to advanced-test-results/browser-coverage.json, including bundled libraries; this is not source line coverage. Backend LCOV is provided by the backend workflow. Node's streaming fetch requires duplex: half for POST; the gateway explicitly supplies it. No live API is contacted in the integrated test.

## Phase 11 — request tracing

The auth gateway forwards only valid UUIDv4 backend X-Request-ID response headers; client-supplied trace IDs are not forwarded. Gateway-local failures receive a separate generated request ID. API errors expose valid request IDs on the Error object for diagnostics without changing existing UI. Monitoring is a separate read-only backend admin endpoint, not routed through the aspirant gateway. No aspirant or import credentials grant monitoring access. The integrated test checks propagation through actual HTTPS and authorized metrics access. No new frontend environment variable required.

## Phase 12 — deployment validation

Production build generates release.json with exact commit and SHA-256 entry asset hashes. CI tests the manifest, read-only live verification and non-destructive rollback candidate preparation. See DEPLOYMENT.md for the full runbook, prerequisites, protection settings and limitations. The push tree gate checks tested source parity; external hosts must enforce promotion gates separately.

### PrepX branding and domain migration
Public React branding is centralized in `src/brand.js`; HTML/PWA metadata and icon files are checked by `tests/brand.test.mjs`. Existing API origins, localStorage/IndexedDB identifiers, routes, cookie/session behavior and data schema remain unchanged. Configure a new frontend subdomain through the hosting provider/DNS before changing any API origin, CSP or CORS allowlist. Offline browser storage and host cookies are origin-scoped: a new subdomain needs users to sign in again and a plan to export or synchronize any local-only data before redirecting the old frontend.

### Aspirant terminology migration
Components, navigation, and signed-in setup use Aspirant and `/sections?mode=aspirant`. Legacy setup URLs redirect to the new mode without dropping additional query parameters. The session marker is migrated to `prepx.aspirant.session`. IndexedDB version 5 atomically renames legacy account quiz identity fields and pending/submission/conflict journals without deleting stores or questions. A conflicting record aborts the upgrade instead of overwriting data. An older version-4 bundle cannot open a version-5 database; rollbacks must first use a compatible IndexedDB version. The account API routes and server storage origin remain unchanged.

### PrepX backend hostname migration
Use `https://prepx-production-26467cec.up.railway.app` for the API. In Cloudflare Pages production settings, update any existing `VITE_API_BASE_URL` and `AUTH_API_ORIGIN` overrides to this exact origin, then redeploy. The defaults and CSP use the new host.
