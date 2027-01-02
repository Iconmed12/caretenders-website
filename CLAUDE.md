Cana - Project Notes for Claude Code
This file gives you (Claude Code) the context and rules for this project. Read it at the start of every session.
What this project is
Cana is a tender procurement platform for UK businesses. They find public sector tenders and use Cana to generate bid responses, with optional human expert review. Built by a solo founder who is not a deep technical developer, so explain things in plain English, no jargon. Launch planned February 2027. Pre-launch, no real customer data yet.
Stack
Netlify (auto-deploys from the main branch), Supabase (project ref igpjfpncfuawikoyzfcd), Stripe, Resend email (hello@getcana.co.uk). Front end is plain HTML/CSS/vanilla JS in public/. Back end is Netlify functions in netlify/functions/. Repo: github.com/Iconmed12/caretenders-website.
How we work
Show the change or design before building it. The founder reviews first and pushes back if things move too fast. Explain in plain English, short and clear. For anything risky (payments, auth, security, deletes, the generation engine), work on a branch, show the plan, get a clear yes before applying. One change at a time, validate before pushing. Never rush the founder into security work.
Hard rules
NO EM DASHES anywhere: not in code, comments, UI text, strings, or emails. Use commas, colons, or hyphens. Strict rule across the whole project.
Branding is "Cana", never "Cana AI". Flag any leftover "Cana AI".
Stripe must stay in £1 TEST mode until the founder explicitly says go live. Go-live amounts in pence: Response Only Review add-on 25000 (£250), Full Tender Review add-on 75000 (£750). (Updated 2026-12-04 from the old £350/£1,000; founder set £250/£750.) Do not change without explicit instruction. NOTE 2027-01-01: Cana is membership-only. Additional reviews are pay-as-you-go through a customer-authorised checkout, never charged automatically. Business credit is retired; historical records must be retained. Included reviews are unchanged. Use £1 Stripe test-key checkout; new checkout refuses live keys until explicit STRIPE_GO_LIVE approval. Mobile compatibility requires separate verification.
No VAT in pricing for now (entity not VAT registered). An unused addVat function is kept for later.
Key code notes
Site auto-deploys from main. Netlify only builds previews from main, not branches, so merge to main to see changes live. After editing JS, run node --check before pushing. There is a checker at scripts/check-refs.js that should report PASS. If a JS file passes ~1000 lines, consider splitting it.
Supabase notes
The public (anon) key can READ and UPDATE but CANNOT DELETE rows by design. Any deletion must go through a server function using the SERVICE key (SUPABASE_SERVICE_KEY). Examples: clear-rejected.js, purge-rejected.js. Row-Level Security (RLS) is currently OFF on tables, a known gap planned for the admin security build closer to launch. Do not just enable RLS without setting up access rules first, it would break the app.
Generation engine
Netlify functions generate the tender responses using the Anthropic API, reading a knowledge base split by sector (care vs commercial, chosen by the tender's category). Needs credit in the Anthropic account. If answers come back as "Response unavailable", the likely cause is empty Anthropic credit, not a code bug.
Known open items (for closer to launch)
Admin security build (founder login, staff logins, lock knowledge base to owner only, enable Supabase RLS properly). Stripe go-live flip (the three amounts above) on the founder's say-so. Keep Anthropic credit topped up before real generation testing.
Manual question entry (mandatory, 2027-01-02)
All tender questions must be entered individually from the official buyer source into the Questions tab. Never rely on AI question extraction; the endpoint is retired. Preserve exact question wording, references, word limits, scoring and lot allocation. For two-stage tenders use the Stage 1 and Stage 2 tabs, and assign the applicable lots. Enter written responses only; there is no answer-type selector. All new questions default to narrative. Preserve older manual/profile classifications without generating them in staged tenders. The customer decides eligibility for Stage 2; no qualification tracking. Upload documents as reference material only, not as a substitute for manually entered questions.

Admin documents and submission details (2027-01-02)
Only three document cards: ITT (uses the existing cana_docs.quality key for compatibility), Service Specifications and Scoring Criteria. Prior question source files appear within ITT; no question extraction. Submission details replaces Completion pack and saves portal, link and buyer-confirmed deadlines only. Historical completion documents and SQ data remain unchanged.

Bid quality (2027-01-02)
Keep the existing Sonnet narrative writer and per-question revision. Check actual buyer scoring, lot scope, deadlines and KPIs; use genuine company examples, distinguish staff and business history, anonymise where requested, and never invent claims or extra contractual obligations. A bounded final model review compares all narrative responses against the available company and buyer references and applies exact, unambiguous in-limit edits. Unresolved checks or incomplete audits are disclosed separately in the Word draft. All placeholder formats are highlighted, and requested attachments are listed separately from the numbered questions. No change to PSQ routing, review charges, or portal submission.


Cana Engine V3 (2027-01-02)
The generation background worker builds a bounded, source-only buyer fact index and calculates elapsed intervals from unambiguous labelled dates. All answers use the same bidder evidence snapshot, exact manually entered question, stage and lot. Each answer receives a structured independent rubric and coverage review, with bounded correction and verification; no forced word truncation or expansion to fill a quota. A compact whole-bid consistency review identifies targeted fixes, then verifies the revised bid again. Generation fails visibly before emailing if an answer or cross-bid check cannot complete after bounded retries. Genuine customer confirmation flags and supporting document checklists remain in the existing Word layout. Do not treat internal scores as buyer marks. No change to PSQ, portal, identity locking, payment, or UI. Test fixture results are not proof of real model accuracy.
