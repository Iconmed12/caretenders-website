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
