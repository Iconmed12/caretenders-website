// Shared Business Account (Corporate Billing) balance logic. Used by member-start
// (when a member asks for an extra review beyond their included allowance) and by
// admin-business-accounts (the admin screen). Keeping it in one place means the
// £1,500 spending limit is enforced the same way everywhere.
//
// Money is in pence throughout. On-account charges live in review_charges with
// status 'on_account' and are summed into the outstanding balance at read time.
// When the member pays, the admin marks them 'settled', which frees the balance.
// Every call uses the SERVICE key (RLS is on; the anon key cannot touch these).

const { enterpriseScope } = require('./_membership');
const { priceFor } = require('./_charges');

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';
const MAX_LIMIT = 150000; // £1,500 in pence

function svcKey(k) {
  return k || process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
}

// The billing identity for a member: the enterprise owner's email when they are
// in a company circle, otherwise their own email. emails = every email sharing
// the account, so on-account charges are summed across the whole company.
async function billingIdentity(email) {
  var lower = (email || '').toLowerCase();
  var scope = await enterpriseScope(lower);
  var accountEmail = (scope && scope.owner_email) ? scope.owner_email : lower;
  var emails = (scope && scope.emails && scope.emails.length) ? scope.emails.slice() : [lower];
  if (emails.indexOf(accountEmail) === -1) emails.push(accountEmail);
  return { accountEmail: accountEmail, emails: emails, isOwner: accountEmail === lower };
}

// Sum of charges currently on account (status on_account) for these emails.
async function outstandingFor(emails, key) {
  try {
    if (!emails || !emails.length) return 0;
    var filter = 'email=in.(' + emails.map(function (e) { return encodeURIComponent(e); }).join(',') + ')';
    var r = await fetch(SB_URL + '/rest/v1/review_charges?' + filter + '&status=eq.on_account&select=amount', {
      headers: { apikey: key, Authorization: 'Bearer ' + key }
    });
    if (!r.ok) return 0;
    var rows = await r.json();
    if (!Array.isArray(rows)) return 0;
    return rows.reduce(function (s, x) { return s + (x.amount || 0); }, 0);
  } catch (e) { return 0; }
}

// Full account state for a member: approval status, approved limit, how much is
// on account now (outstanding), and what is left to spend (available).
async function accountStateFor(email, key) {
  key = svcKey(key);
  var ident = await billingIdentity(email);
  var account = null;
  try {
    var r = await fetch(SB_URL + '/rest/v1/business_accounts?account_email=eq.' + encodeURIComponent(ident.accountEmail) + '&select=*&limit=1', {
      headers: { apikey: key, Authorization: 'Bearer ' + key }
    });
    if (r.ok) { var rows = await r.json(); account = (Array.isArray(rows) && rows[0]) || null; }
  } catch (e) { account = null; }
  var status = account ? account.status : 'none';
  var limit = account ? (account.spending_limit || 0) : 0;
  var outstanding = (account && status === 'approved') ? await outstandingFor(ident.emails, key) : 0;
  var available = Math.max(0, limit - outstanding);
  return {
    accountEmail: ident.accountEmail, emails: ident.emails, isOwner: ident.isOwner,
    status: status, limit: limit, outstanding: outstanding, available: available
  };
}

// Record one review as an on-account charge. Returns { ok, row } or { ok:false }.
async function chargeReviewOnAccount(opts, key) {
  key = svcKey(key);
  var amount = (opts.amount != null) ? opts.amount : priceFor(opts.reviewType);
  try {
    var r = await fetch(SB_URL + '/rest/v1/review_charges', {
      method: 'POST',
      headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({
        user_id: opts.userId || null,
        email: (opts.email || '').toLowerCase(),
        review_type: opts.reviewType,
        tender_id: opts.tenderId || '',
        tender_title: opts.tenderTitle || '',
        amount: amount,
        status: 'on_account'
      })
    });
    if (!r.ok) return { ok: false };
    var arr = await r.json();
    return { ok: true, row: (Array.isArray(arr) && arr[0]) || null };
  } catch (e) { return { ok: false }; }
}

// Mark every on-account charge for these emails as settled (the member has paid
// their outstanding balance), which frees their available balance. paid_at is an
// existing column, so no schema change is needed. Returns how many were settled.
async function settleOnAccount(emails, key) {
  key = svcKey(key);
  if (!emails || !emails.length) return 0;
  var filter = 'email=in.(' + emails.map(function (e) { return encodeURIComponent(e); }).join(',') + ')&status=eq.on_account';
  try {
    var r = await fetch(SB_URL + '/rest/v1/review_charges?' + filter, {
      method: 'PATCH',
      headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({ status: 'settled', paid_at: new Date().toISOString() })
    });
    if (!r.ok) return 0;
    var rows = await r.json();
    return Array.isArray(rows) ? rows.length : 0;
  } catch (e) { return 0; }
}

// Alert the Cana team by email (Resend). Best-effort; never throws.
async function notifyTeam(subject, html) {
  try {
    var key = process.env.RESEND_API_KEY;
    if (!key) return;
    var from = process.env.RESEND_FROM_EMAIL || 'noreply@getcana.co.uk';
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 'Cana Bids <' + from + '>', to: 'hello@getcana.co.uk', subject: subject, html: html })
    });
  } catch (e) {}
}

function reviewLabel(type) { return type === 'full' ? 'Full Tender Review' : 'Response Only Review'; }

module.exports = {
  MAX_LIMIT, billingIdentity, outstandingFor, accountStateFor,
  chargeReviewOnAccount, settleOnAccount, notifyTeam, reviewLabel
};
