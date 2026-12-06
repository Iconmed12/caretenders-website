// Starts a Cana generation job for an ACTIVE MEMBER without a Stripe payment.
// Mirrors cana-verify's job creation exactly; membership is re-verified
// server-side so the bypass cannot be forged from the browser.

const { checkRate, checkKey, tooMany } = require('./_rate-limit');
const { memberInfo, enterpriseSeatOwner, companyProfileByUser, enterpriseScope } = require('./_membership');
const { limitsFor, countReviewUsage, recordReviewUsage } = require('./_reviews');
const { priceFor } = require('./_charges');
const { accountStateFor, notifyTeam, reviewLabel } = require('./_account');

exports.handler = async (event) => {
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };
  if (!(await checkRate(event, 'member-start', 8, 60))) return tooMany(cors);

  try {
    const { companyDetails, tenderId, tenderTitle, includeSq, accessToken, wantsReview, reviewSessionId, includedReview } = JSON.parse(event.body);
    const email = (companyDetails && companyDetails.email || '').trim().toLowerCase();
    if (!email || !tenderId) {
      return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Missing email or tender' }) };
    }

    const sbKey = process.env.SUPABASE_ANON_KEY;                                   // for the /auth/v1/user identity check
    const svcKey = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY; // for DB (works once RLS is on)
    const sbUrl = 'https://igpjfpncfuawikoyzfcd.supabase.co';

    // ── Identity check: the login token must belong to this email ──
    // Knowing a member's email is not enough; they must be signed in as them.
    if (!accessToken) {
      return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'Please sign in to use your membership' }) };
    }
    const userRes = await fetch(sbUrl + '/auth/v1/user', {
      headers: { apikey: sbKey, Authorization: 'Bearer ' + accessToken }
    });
    if (!userRes.ok) {
      return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'Sign-in could not be verified. Please sign in again.' }) };
    }
    const userData = await userRes.json();
    const authedEmail = (userData && userData.email || '').toLowerCase();
    if (!authedEmail || authedEmail !== email) {
      return { statusCode: 403, headers: cors, body: JSON.stringify({ error: 'This membership belongs to a different account. Sign in with the email you joined with.' }) };
    }

    // ── Server-side membership check (never trust the browser) ──
    // memberInfo checks the person's own subscription first (unchanged), then
    // falls back to the enterprise owner's subscription for an active seat.
    const mem = await memberInfo(email);
    if (!mem.member) {
      return { statusCode: 403, headers: cors, body: JSON.stringify({ error: 'No active membership found for ' + email }) };
    }

    // ── Enterprise members bid under the shared LEGAL ENTITY ──
    // Only the legal company name (and founding year) come from the account owner,
    // so every department bids under the same registered company. Everything else
    // (services, CQC, accreditations, case studies, key people) is the member's own
    // department profile. Enforced server-side. Owners and solo members unaffected.
    var effectiveCo = Object.assign({}, companyDetails || {}, { email: email });
    try {
      var seat = await enterpriseSeatOwner(email);
      if (seat) {
        var op = await companyProfileByUser(seat.owner_user_id);
        if (op) {
          effectiveCo.name = op.company_name || effectiveCo.name || '';
          if (op.founded_year) effectiveCo.founded = op.founded_year;
        }
      }
    } catch (e) { /* on any error, fall back to what the member sent */ }

    // ── Paid add-on: verify the REAL Stripe payment before generating ──
    // A member's base bid is free, but a paid add-on (expert review) must be
    // paid for. We retrieve the exact Stripe checkout session by id and confirm
    // it is paid, is a review product, and is for THIS tender. This closes the
    // hole where someone could hit the return URL without paying.
    var verifiedTier = 'none';
    var reviewScope = null;   // 'response' | 'full' for an included expert review
    var reviewSource = null;  // 'included' when covered by the plan, else paid
    if (wantsReview) {
      if (!reviewSessionId) {
        return { statusCode: 402, headers: cors, body: JSON.stringify({ error: 'Add-on payment was not found. Please try again or email hello@getcana.co.uk' }) };
      }
      const stripeKey = process.env.STRIPE_SECRET_KEY || process.env.Stripe_Key;
      const sessRes = await fetch('https://api.stripe.com/v1/checkout/sessions/' + encodeURIComponent(reviewSessionId), {
        headers: { Authorization: 'Bearer ' + stripeKey, 'Stripe-Version': '2024-06-20' }
      });
      const sess = await sessRes.json();
      const okPaid = sess && sess.payment_status === 'paid';
      const okProduct = sess && sess.metadata && sess.metadata.product === 'review';
      const okTender = sess && sess.metadata && String(sess.metadata.tender_id || '') === String(tenderId);
      if (!okPaid || !okProduct || !okTender) {
        return { statusCode: 402, headers: cors, body: JSON.stringify({ error: 'Add-on payment could not be confirmed. If you were charged, email hello@getcana.co.uk with your reference.' }) };
      }
      verifiedTier = (sess.metadata.tier === 'review_docs') ? 'review_docs' : 'review';
      reviewSource = 'paid';
    } else if (includedReview === 'response' || includedReview === 'full') {
      // Plan-included expert review: FREE, capped per calendar year, shared
      // across the company. No Stripe. Document completion is never included,
      // so this only ever flags an expert review (tier 'review'); an included
      // full review just widens the scope to the whole bid.
      var plan = (mem.sub && mem.sub.plan) || null;
      var limit = (limitsFor(plan)[includedReview]) || 0;
      if (limit <= 0) {
        return { statusCode: 403, headers: cors, body: JSON.stringify({ error: 'Your plan does not include this review. You can add it on getcana.co.uk.' }) };
      }
      var scope = await enterpriseScope(email);
      var scopeEmails = scope && scope.emails && scope.emails.length ? scope.emails : null;
      var used = await countReviewUsage(scopeEmails, userData.id, includedReview, svcKey);
      if (used >= limit) {
        // Included allowance for this review is used up this year. Instead of
        // charging a card, put the extra review on the member's Business Account
        // balance (Corporate Billing). If it fits, bill it on account and carry
        // on; if not, refuse the review and alert the team so we can contact them
        // to settle. The base bid is still free, so the client can generate the
        // plain bid.
        var acct = await accountStateFor(email, svcKey);
        var cost = priceFor(includedReview);
        var label = reviewLabel(includedReview);
        if (acct.status !== 'approved' || cost > acct.available) {
          await notifyTeam(
            'Review needs arranging (over balance): ' + email,
            '<p>' + email + ' asked for a <b>' + label + '</b> on "' + (tenderTitle || tenderId) + '" but it cannot go on their account.</p>' +
            '<p>Account status: <b>' + acct.status + '</b>. Approved limit: &pound;' + (acct.limit / 100).toFixed(0) + '. Already on account: &pound;' + (acct.outstanding / 100).toFixed(0) + '. Available: &pound;' + (acct.available / 100).toFixed(0) + '. This review: &pound;' + (cost / 100).toFixed(0) + '.</p>' +
            '<p>Please contact them to settle the outstanding balance before they can use more.</p>'
          );
          return { statusCode: 402, headers: cors, body: JSON.stringify({
            error: 'This extra review would take you over your account balance.',
            reviewBlocked: true, available: acct.available, cost: cost
          }) };
        }
        // Fits within their balance: proceed. The single on-account charge row is
        // written once by the generation step (generate-cana-background), so the
        // delivery board and the running balance come from one record. No yearly
        // allowance is consumed (the review is billed, not included).
        verifiedTier = 'review';
        reviewScope = includedReview;
        reviewSource = 'on_account';
      } else {
        await recordReviewUsage({ email: email, user_id: userData.id, tender_id: tenderId, review_type: includedReview }, svcKey);
        verifiedTier = 'review';
        reviewScope = includedReview;
        reviewSource = 'included';
      }
    }

    // ── Daily anti-extraction cap: at most 10 DISTINCT tenders per member per
    // day. Multi-lot is safe: extra lots of the same tender do not count again,
    // because the first generation for a tender "claims" it for the day and only
    // that first one is counted against the daily variety cap. ──
    var dayStr = new Date().toISOString().split('T')[0];
    var firstForTender = await checkKey('gentender:' + authedEmail + ':' + dayStr + ':' + tenderId, 1, 86400);
    if (firstForTender) {
      var underDailyCap = await checkKey('genvariety:' + authedEmail + ':' + dayStr, 10, 86400);
      if (!underDailyCap) {
        return { statusCode: 429, headers: cors, body: JSON.stringify({ error: 'You have reached today\'s limit of 10 tenders. Please email hello@getcana.co.uk if you need more today.' }) };
      }
    }

    // ── Create job record (identical shape to cana-verify) ──
    var jobId = 'job_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8);
    var jobRes = await fetch(sbUrl + '/rest/v1/cana_jobs', {
      method: 'POST',
      headers: { apikey: svcKey, Authorization: 'Bearer ' + svcKey, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({
        id: jobId,
        status: 'pending',
        tender_id: tenderId,
        client_email: email,
        client_name: companyDetails && companyDetails.name || '',
        created_at: new Date().toISOString()
      })
    });
    console.log('Member job created:', jobRes.status, jobId, email);

    return {
      statusCode: 200,
      headers: cors,
      body: JSON.stringify({
        member: true,
        jobId,
        email,
        tenderId,
        includeSq: !!includeSq,
        wantsReview: verifiedTier !== 'none',
        tier: verifiedTier,
        reviewScope: reviewScope,
        reviewSource: reviewSource,
        companyDetails: effectiveCo
      })
    };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};
