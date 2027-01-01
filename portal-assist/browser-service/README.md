# Cana Portal Assist browser service

Persistent Node/Playwright worker for an explicitly authorised ProContract login.
This is executable infrastructure, not a website mockup. It is not deployed yet.

## What exists

- A separate Chromium process and disposable browser context per member and
  organisation, no stored browser profiles, cookies, screenshots or credentials.
- An authenticated private HTTP protocol, with request-body signatures, short
  timestamps, nonce replay protection, exact account ownership, capacity limits,
  frame sequencing, login-only pointer/key/text controls, expiry and disconnect.
- The browser accepts only exact HTTPS ProContract origin requests, blocks
  service workers, WebSockets, downloads and popups, and stops interactive input
  after a verified authenticated route and marker.
- A server-only HTTPS client and a Netlify gateway guarded by the existing active
  membership check, separate current Portal Assist entitlement and rate limits.
- No external writes, generation job dispatch, account identity verification,
  final submission, pricing, declarations, signatures or document uploads yet.

## Run and deployment

The service is built as a standalone container, **not** a Netlify function. A
persistent container/VM is needed for browser session lifetime. Build the
Dockerfile in this directory on a Linux host with container tooling and the
Chromium user-namespace sandbox enabled. Do not disable the sandbox if it fails.
Use non-root execution, a restrictive seccomp profile that permits Chromium's
required namespace operations, resource limits, ephemeral writable storage,
and a network policy that permits only the verified portal egress and trusted
DNS; deny metadata, private networks and other outbound connections.

Start with a single replica: sessions and nonce state are process-local and are
destroyed on restart. Terminate TLS at a private HTTPS gateway and do not log
request bodies, authentication headers, screenshots, or response bodies. Set
the same randomly generated 32-byte hex signing key in the service and the
Netlify Functions environment; never expose it to frontend JavaScript.

Required private service variables:
- CANA_BROWSER_SIGNING_KEY (64 hexadecimal characters)
- PORTAL_ASSIST_PROVIDER_AUTHORISED=true only after authorised access verified
- PROCONTRACT_LOGIN_PATHS: comma-separated exact known login routes, including /Login
The login detector uses the observed /SupplierPostLoginHome route plus exact, unique, visible Vendor profile and Workgroups labels. These were observed in a supplier screenshot; the actual Chromium login flow still needs verification before access is enabled. This is not supplier identity verification.

Netlify gateway variables:
- CANA_BROWSER_URL: private HTTPS worker origin
- CANA_BROWSER_SIGNING_KEY: matching shared key
- PORTAL_ASSIST_BROWSER_ENABLED=true only after host and access verification

Member login and current entitlement must be checked on every gateway call.
This endpoint uses the existing entitlement table and does not grant membership
or change Stripe. No production variables or database grants were created.
 
## Integration contract

POST to the gateway with action sessions, status, frame, input or disconnect;
portal is procontract, and subsequent actions use the sessionId returned from
the start. Frame returns a JPEG (base64) and single-use frameId. Input accepts
only bounded clicks, limited keyboard keys, text or scrolling tied to that
frameId. Remote login runs in the provider page; no credentials are saved.
The frontend does not call the worker directly. Status connected means a
verified authenticated page, not yet proof of the intended supplier entity.
Require a separate verified supplier identity binding before authorising
tender automation. Session loss returns the user to login or requests reconnect.

## Verification

Run `node --test service.test.js` in this directory, and
`node --test tests/portal-assist-browser-gateway.test.js` at repository root.
The tests exercise a real HTTP server but inject synthetic browser state; they
do not exercise Chromium or ProContract. A working Chromium binary is absent
in the current workspace. Before production, build the container and run
browser tests on the target host against a controlled login fixture, including
cross-origin redirects, concurrent users, resource exhaustion, session
termination, expiry and unexpected navigation. Verify supplier permission and
login/authenticated route markers against the real portal without storing login
details or bypassing CAPTCHA, MFA, or access restrictions.

Then connect the member-facing login view, verify the intended supplier
identity, and integrate the existing PSQ/quality-generation worker. Add safe
revocation, job-scoped session leases, current entitlement checks within the
worker, durable job state and read-back verification before any portal edits.
