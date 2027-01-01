# One-click Portal Assist worker (development)

This replaces the per-answer approval concept for the future premium package. It is not a production integration, does not contact ProContract, and does not change Cana Gold or Stripe.

## Flow

1. Existing Generate action sends the exact tender identifier and an idempotency key to a future authenticated server endpoint.
2. Server verifies member identity, organisation, separate Portal Assist entitlement and explicit portal connection. The enqueue operation returns a durable job ID.
3. Independent worker runs discovery, verifies the tender and portal account, expresses interest only where explicitly authorised and non-binding, reads the PSQ and quality questions, and requests evidence-backed answers from the existing Cana generator.
4. It writes only allowlisted, verified field mappings, checks every write, uploads only approved evidence or completed questionnaires to a verified destination, and records exceptions.
5. Existing mobile or web UI polls the same job ID. The user can close their device. Final review and submission are always the customer's responsibility.

The local JSON job store is a single-process development component, not a production database or distributed queue. The production worker needs transactional locks, current entitlement checks, per-tenant authentication, durable job dispatch, audit events, secure document storage, cancellation, and recovery. No external portal write may be blindly retried after interruption.

## Adapter and generator contracts

The worker takes trusted server-side callbacks for current authorisation, ProContract discovery, expressing interest, reading questions, filling fields and uploading files. It does not accept these callbacks or organisation identity from public input. The real adapter must independently enforce account ownership, allowed actions, exact tender identity, current grant, label/input matching and read-back verification. There is intentionally no submit, pricing, signing or acceptance operation.

Existing Cana generation must be bridged to the worker using verified organisation and tender IDs. Field mappings and evidence references must be verified by the server (never trusted from AI output alone). The development tests use synthetic answers and an in-memory adapter. No ProContract live connector, hosted runner or AI generator bridge is implemented yet.

Word processing supports ordinary .docx two-column question/answer tables with exact approved mappings and blank simple answers. It preserves the original package parts outside the main document XML, keeps existing answer formatting, and leaves unsupported structures and protected fields for manual completion. It does not yet support arbitrary Word layouts, content controls, PDFs or legacy .doc. Its output must be connected to the verified document/upload adapter before use. A production document classifier and malware scanning are additionally required.

## Tests

    node --test worker/jobs.test.js tests/prototype.test.js
    cd worker
    python -m pip install -r requirements.txt
    python -m unittest -v test_word

All fixtures are fictional. No browser or real supplier account is needed. Do not use this runner with customer data until scope, portal permission and security have been verified.

## Next

- Obtain authorised ProContract test access and verify permissible automation and login/session mechanisms.
- Build and test the ProContract adapter against actual supported tender layouts plus Word document attachments.
- Connect the existing Cana generator, tenant evidence and durable database queue. Add the feature entitlement and one-click progress to the existing member dashboard only.
- Run controlled portal tests, including account boundaries, permitted interest, draft saves, uploads, manual exceptions, session expiry and interruption. No live submission.
- Add In-tend as a separate adapter later; no other portal support in this release.

## Observed ProContract layout compatibility

A read-only inspection of a signed-in supplier draft confirmed separate activity,
draft summary, question index, and individual answer pages. A question may be
an individual text response or a dedicated file attachment. The portal can also
require separate additional information and Central Digital Platform information.
The questionnaire may contain a whole confirmations section, including AI usage
and accuracy declarations; all these remain manual.

`procontract-reader.js` validates the exact response, evaluation and activity
scope, recognises the observed question row layout, identifies simple text and
attachment controls, and classifies supporting documents and quality question
sources. It is read-only, accepts an already authorised Playwright page, and
never saves, uploads, or signs in. Its parser and policy tests use fictional
identifiers and labels; no account information, tender documents or answers
are included in this repository. The code has not been exercised in a live
browser: the layout was inspected separately through an authorised interactive
session. The quality PDF classification identifies input for the existing
generation engine; it is not a PDF completion or upload implementation.

Run `node --test worker/procontract-reader.test.js worker/jobs.test.js tests/prototype.test.js`
for the expanded suite. A real authorised integration host and vendor-permitted
access are still needed for live automation and write tests.

## Existing Cana engine handoff (development branch)

The existing generator produces quality drafts and Word files, then sends emails; its normal result endpoint exposes only status. The new opt-in capture hook in the generator calls a service-role-only RPC after the quality generation batch, before the existing document assembly and delivery. It is disabled unless PORTAL_ASSIST_CAPTURE_ENABLED is exactly true. The migration in sql/portal_assist_generation.sql is not applied. It introduces separate, default-disabled premium entitlements and expiring links to the exact generation job, organisation, requesting user, tender and lot. No grant or link is created by a public request. Existing Gold and review flows are unchanged.

The worker generation bridge reads the linked result only after the existing generator reports complete. It uses exact question matching for quality drafts and trusted evidence resolution for PSQ facts. A generated draft is never automatically promoted to a verified answer, and the verifier must attest to the original exact answer with tenant-scoped evidence. Pricing, legal, existing answers and incomplete draft markers are filtered. No AI calls, emails or database changes were performed in the development tests.

Before deployment: apply and exercise the migration against a disposable development database, build the trusted entitlement/link provisioning endpoint, bind the Cana tender/lot to the exact authorised ProContract activity/response, implement the actual Evidence Vault resolver and evidence verifier, set up private storage and expiry cleanup for captured draft contents, and connect an authorised browser runner. The capture hook and bridge have unit tests but have not been run against the real generation service or database. The production environment remains untouched.
