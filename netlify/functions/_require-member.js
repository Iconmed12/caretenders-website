// Shared server-side membership gate for member-only dashboard endpoints.
//
// requireMember(event, cors) verifies the Supabase access token (so the caller is
// signed in and is who they claim), then checks membership server-side via
// memberInfo (their own active subscription, or an active enterprise seat on the
// owner's subscription). Returns { denied, user, mem }:
//   - denied: a ready-to-return 401/403 response, or null to proceed.
//   - user:   { id, email } when the token is valid.
//   - mem:    the memberInfo result when a member.
//
// This is the "server membership check now" backstop: the browser already hides
// the dashboard from non-members, but these endpoints must not trust that.
// (Full table-level RLS is a separate, later hardening step.)
//
// The file name starts with "_" so Netlify bundles it as a helper, not an
// endpoint.

const { memberInfo } = require('./_membership');

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';

async function verifyUser(event) {
  try {
    var hdrs = (event && event.headers) || {};
    var auth = hdrs.authorization || hdrs.Authorization || '';
    var token = auth.indexOf('Bearer ') === 0 ? auth.slice(7).trim() : '';
    if (!token) return null;
    var anon = process.env.SUPABASE_ANON_KEY;
    var res = await fetch(SB_URL + '/auth/v1/user', { headers: { apikey: anon, Authorization: 'Bearer ' + token } });
    if (!res.ok) return null;
    var u = await res.json();
    if (!u || !u.email || !u.id || !u.email_confirmed_at) return null;
    return { id: u.id || null, email: (u.email || '').toLowerCase() };
  } catch (e) { return null; }
}

async function requireMember(event, cors) {
  var headers = cors || { 'Content-Type': 'application/json' };
  var user = await verifyUser(event);
  if (!user) {
    return { denied: { statusCode: 401, headers: headers, body: JSON.stringify({ error: 'Please sign in.' }) }, user: null, mem: null };
  }
  var mem = await memberInfo(user.email, user.id);
  if (!mem || !mem.member) {
    return { denied: { statusCode: 403, headers: headers, body: JSON.stringify({ error: 'This area is for Cana members. Become a member to access your dashboard.', member: false }) }, user: user, mem: mem || null };
  }
  return { denied: null, user: user, mem: mem };
}

module.exports = { verifyUser, requireMember };
