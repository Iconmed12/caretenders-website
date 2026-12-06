# Cana - Launch Checklist

Last updated: 2026-06-13 (late)

This is the living pre-launch checklist. Ask Claude "where are we on launch"
at any time (7pm or otherwise) and it will read this file and give you the
current state. Claude updates this file as items are completed.

## Status key
- [ ] not started
- [~] in progress
- [x] done

---

## 1. Membership system (core commercial engine)
- [x] Stripe webhook recording members (subscriptions table)
- [x] Welcome email naming the linked membership email
- [x] Membership check + sign-in gated bypass (no payment for members)
- [x] Member dashboard: skips form, shows status + profile + generate
- [x] Members review SQ before generation
- [x] Member status pill in nav
- [x] "Your plan" badge + "Upgrade or manage" button on plans page
- [x] Renewal date shown (fallback from signup + term for now)

## 2. Expert Review (£300 add-on)
- [x] Checkbox on member dashboard
- [x] Card on results page (members + non-members)
- [x] Payment fires after generation starts
- [x] Ops notification live: review purchase emails consulting@icongrp.co.uk
      with client email, tender title and ID, reply-to set to the client
- [ ] Decide + add scope line ("up to ~10 questions, larger quoted") and the
      48h turnaround promise wording on the card

## 3. Cana generation quality (LAUNCH BLOCKERS)
- [x] Response truncation: max_tokens raised 4000 -> 8000 per answer, generated
      one question at a time so each gets full budget. Verified clean on 5 real bids
- [~] Genericness: Key People section added to profile (named staff by role) and
      fed into generation; KPIs + social value now flow in too. Still want richer
      contract-example prompting in onboarding to push specificity further
- [x] Word-count control: answers generated to each question's limit AND a
      count vs limit line shown under each answer (green within, red over)
- [x] Em dashes stripped from all generated output (house rule)
- [x] [INSERT: ...] gaps render bold red in the Word doc with a review banner

## 3b. Onboarding profile depth (the real genericness fix)
- [~] Key People capture live (Registered Manager, Safeguarding Lead, Operations
      Lead, Nominated Individual, Care Coordinator, Other)
- [x] Contract examples section live (up to 3, full PSQ fields), fed into both
      written answers and the SQ contract table, always re-tailored to the spec
- [x] Supabase columns added: key_people jsonb, contract_examples jsonb
- [ ] Optional later: knowledge base of strong example ANSWERS for written
      scored questions (separate from form-filling, helps answer quality)

## 3c. Profile reuse when bidding (mostly done)
- [x] Signed-in account holders: bid form pre-fills from saved profile
      (name, staff, founded, CQC, services, regions, experience)
- [x] Staff and founded-year field name mismatches fixed across member +
      non-member paths
- [ ] Company-number step: skip the Companies House lookup when the profile
      already has the company number (PARKED, do later)

## 3d. SQ auto-fill - PAUSED for launch (decision)
- [x] SQ document auto-fill switched OFF (hidden, not deleted). Reason: never
      fully completed every SQ format; a partly-filled legal form risks more
      work for the client and looks unreliable.
- [x] Launch on the reliable core: Cana writes the tender RESPONSES, delivered
      as Word docs. Expert Review still applies to those responses.
- [ ] FUTURE: perfect SQ filling against many real council formats, then
      relaunch as an announced upgrade ("Cana now completes your SQ").
- Switch-back: includeSq flags + the if(false) guard in cana-sq.js + the early
      return in populateSqStep. All SQ code retained.

## 4. Delivery + fulfilment
- [ ] Full delivery pack email retest: confirm completion docs + checklist +
      portal link all land via generate-cana-background end to end
- [x] SQ fill engine v2 rebuilt and live: tested against 7 real council SQs,
      handles contract grids, right-cell/below-cell layouts, supplier name.
      Contract examples from profile auto-fill the SQ contract table.
- [ ] Watch real SQ output across more councils, refine matching as needed

## 4b. Email migration to Cana domain (plan as one pass)
- [ ] Verify the Cana domain in Resend (add DNS records) so emails can send
      from e.g. noreply@cana.ai / hello@cana.ai
- [ ] Create mailboxes on the Cana domain (WorkMail or similar): hello@,
      review@ (dedicated review inbox, separate from consulting@), noreply@
- [ ] Then Claude updates every address across the site + functions in ONE
      pass (sending from, review alert to, contact addresses)
- [ ] Do NOT point code at cana.ai before the domain is verified or email
      delivery will break. Stays on icongrp.co.uk until then.
- Note: dedicated review inbox idea -- review alerts currently go to
  consulting@icongrp.co.uk which also receives every submission, so they get
  buried. A separate review@ address is the fix, bundled into this migration.

## 5. Payments go-live (ONE coordinated switch, after ALL testing approved)
- Cana is now MEMBERSHIP-ONLY on the desktop site. There is NO self-serve card
  checkout to flip at go-live on desktop:
      - Membership (Cana Gold) is invoiced by hand via the admin invoice
        generator, not a self-serve Stripe subscription.
      - The £480 one-off single bid has been removed (membership-only).
      - Extra reviews (Response Only £250 / Full Tender £750) go on the member's
        Business Account balance and are invoiced, never charged to a card on the
        desktop site.
- [ ] Mobile app ONLY: flip the £1 TEST amount to real prices in request-review.js
      (Response Only Review 25000, Full Tender Review 75000) when the app card
      path goes live. Keep the £1 guard until then. (Deferred: app path not yet
      brought to the membership-only model.)
- [ ] Confirm STRIPE_SECRET_KEY is set in Netlify (needed for the app card path)

## 6. Security hardening (LAST, before any marketing push)
- [ ] Admin password protection (admin.html currently open to anyone with URL)
- [ ] RLS on all tables incl. subscriptions, with policies
- [ ] Functions switched to service-role key (bypasses RLS server-side)
- [ ] Signed-token admin auth + CORS lockdown
- [ ] Record all Netlify env var values somewhere private + secure

## 7. Backups + infrastructure
- [x] Supabase Pro purchased (daily automated DB backups now available)
- [ ] Confirm daily backups + point-in-time recovery are toggled ON in
      Supabase dashboard (Database > Backups)
- [x] Netlify env var values recorded privately by Joel
- [ ] Optional: weekly manual CSV export of tenders + subscriptions tables

## 8. Open decisions (Joel only)
- [x] Homepage 94% stat -- REMOVED
- [x] £480-credit-toward-membership offer -- DECIDED NO
- [ ] Daily matched-tenders member email -- build now or post-launch

## 9. FUTURE ROADMAP (~12 months out, AFTER bidding product is established)
Expansion beyond bidding into the rest of the supplier procurement journey:
find -> win -> DELIVER. The "after they win" side is the big recurring-revenue
opportunity and is underserved for SMEs. Do NOT build until the core bidding
product is live and has winning customers who pull us into it.

Post-win contract management (the priority direction):
- [ ] Mobilisation plans + checklists (the 4-12 week scramble after winning:
      staffing, training, policies, TUPE) -- generate tailored to the contract
- [ ] Ongoing performance reporting -- template + part-automate the KPI/outcome
      returns councils require (quarterly/monthly), with due-date reminders.
      RECURRING revenue, sticky, genuinely painful for providers = ideal
- [ ] Compliance + audit readiness tracker -- CQC, safeguarding, insurance,
      DBS, policy reviews; flag what is expiring (extends existing CQC data)
- [ ] Variations / change requests -- draft them like we draft bids
- [ ] Renewal loop -- log outcomes/satisfaction/achievements THROUGHOUT the
      contract so the re-tender bid half-writes itself from real delivery data
      (closes the loop back into the core bidding product)

Earlier-stage expansion (nearer-term, still bidding-adjacent):
- [ ] Smarter tender matching + qualification ("these 3 are worth your time")
- [ ] Bid/no-bid scoring -- predict likelihood of scoring well before they
      invest effort
- [ ] Framework / DPS management -- get onto lists, win the mini-competitions
- [ ] Tender intelligence data product -- win rates, pricing benchmarks, who
      buys what (this is where "Procurement Intelligence" earns its name)

Strategic note: this arc (find -> win -> deliver) is why "Cana Procurement
Intelligence" is not overreach -- it is the roadmap. Bidding stays the anchor;
growth goes earlier (find/qualify) and later (deliver/keep the contract).
Revenue shifts from transactional (pay-per-bid) to recurring (pay monthly to
keep delivering), which is a bigger, stickier business.

---

## Done this far (for confidence)
The entire membership commercial layer is live and working: a member can pay,
be recorded, get a welcome email, sign in, land on a tailored dashboard, review
their SQ, generate unlimited bids with no further payment, optionally add a £300
expert review, and see their status reflected across the nav, profile and plans
pages. All payments remain in £1 TEST mode until the coordinated go-live flip.
