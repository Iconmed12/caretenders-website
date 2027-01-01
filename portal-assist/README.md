# Cana Portal Assist - development prototype

A separate future Cana package. No Cana Gold pricing, permissions, billing, Stripe or production deployment has been changed.

## What is implemented

- Browser-style two-column workspace with questionnaire preview and evidence-backed answer review.
- A standalone, synthetic supplier questionnaire and fictional evidence profile.
- A fixture runner for development and a separate Playwright Chromium runner with isolated, temporary browser processes.
- Explicit approval of each draft, server-side allowlisting and a one-use scan token.
- No automatic declarations, file uploads, financial claims without evidence or tender submission.
- Existing field values are preserved; writes are verified by reading back the portal field.
- Local session cookies, same-origin checks, short session expiry, concurrency cap and session isolation.
- The Chromium runner is explicitly limited to the local synthetic fixture; it cannot visit ProContract or any external website.

## Run locally (no browser install needed for fixture mode)

With Node 22 or newer:

```sh
npm test
npm start
```

Open http://127.0.0.1:8765. Fixture mode is a simulation, not a remote browser.

To generate the self-contained offline preview:

```sh
node scripts/build-preview.js
```

Open `portal-assist-preview.html` in a browser. No server or customer login is required for this preview.

## Chromium runner

On a development host that can install the pinned dependencies and run a sandboxed Chromium process as a non-root user:

```sh
npm install
npx playwright install chromium
npm run test:browser
npm run start:browser
```

If using an installed compatible Chromium binary, set CHROMIUM_EXECUTABLE. Do not disable Chromium's sandbox. The pinned Playwright dependency is 1.62.1; generate and verify the npm lockfile on a host with registry access before deployment. This workspace's offline cache was missing its registry metadata and its Chromium executable. Fixture tests pass; the Chromium end-to-end test remains blocked and fails deliberately rather than pretending the browser is running.

## Next technical milestone

1. Confirm Proactis permits the specific automation and data handling; obtain a supplier-authorised test environment, preferably with a draft questionnaire. Do not collect customer passwords or bypass third-party security controls.
2. Provision a managed, isolated browser service or a dedicated long-lived browser host. Netlify Functions are not the long-lived browser session server.
3. Implement authenticated live browser streaming and direct customer sign-in. No keystroke recording, credential storage or cookie sharing. Sessions must use per-user isolation, network allowlists, short expiry, token binding and rate limits.
4. Implement the ProContract field adapter using authorised test questionnaire layouts. Keep unknown fields, mandatory declarations, uploads and final submission human-controlled.
5. Connect the existing Cana company profile and Evidence Vault via a server-side evidence retrieval API. Authorise tenant access and document use; use explicit evidence citations, missing-evidence flags and a human approval checkpoint. The fixture mapper is deterministic, not an AI generation backend.
6. Add separate Portal Assist entitlements and billing only after functionality and per-session costs have been validated. No Gold access by default.
7. Audit data flows, credentials, permissions, logs and concurrency. Only then deploy to a restricted pilot; no production release without approval.

## Scope and guardrails

The prototype listens only on 127.0.0.1, refuses production mode, and uses synthetic data. It intentionally contains no third-party login forms, external portal credentials, API keys or customer files. The local session cookie is not a production identity or entitlement system. The offline preview is local simulation only and cannot establish live remote sessions.
