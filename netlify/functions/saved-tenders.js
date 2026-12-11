// A member's saved (bookmarked) tenders. GET lists them, POST saves one, DELETE
// removes one. Auth is the member's Bearer access token; all database access is
// with the service key and every query is scoped to that member's user_id, so a
// member can only ever see or change their own saved list.

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';
const cors = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
};

async function verifyUser(event) {
  const hdrs = (event && event.headers) || {};
  const auth = hdrs.authorization || hdrs.Authorization || '';
  const token = auth.indexOf('Bearer ') === 0 ? auth.slice(7).trim() : '';
  if (!token) return null;
  const anon = process.env.SUPABASE_ANON_KEY;
  const res = await fetch(SB_URL + '/auth/v1/user', { headers: { apikey: anon, Authorization: 'Bearer ' + token } });
  if (!res.ok) return null;
  const u = await res.json();
  if (!u || !u.id) return null;
  return { id: u.id, email: (u.email || '').toLowerCase() };
}

function svcKey() {
  return process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };

  const user = await verifyUser(event);
  if (!user) return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'Please sign in.' }) };

  const key = svcKey();
  if (!key) return { statusCode: 500, headers: cors, body: JSON.stringify({ error: 'Server not configured.' }) };
  const sbHeaders = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };

  try {
    if (event.httpMethod === 'GET') {
      const res = await fetch(
        SB_URL + '/rest/v1/saved_tenders?user_id=eq.' + user.id + '&select=*&order=created_at.desc',
        { headers: sbHeaders }
      );
      const rows = res.ok ? await res.json() : [];
      return { statusCode: 200, headers: cors, body: JSON.stringify({ saved: rows }) };
    }

    if (event.httpMethod === 'POST') {
      const body = JSON.parse(event.body || '{}');
      const tender = body.tender || {};
      const tenderId = String(tender.id != null ? tender.id : (tender.reference != null ? tender.reference : '')).trim();
      if (!tenderId) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'No tender to save.' }) };

      const row = {
        user_id: user.id,
        tender_id: tenderId,
        title: tender.title || null,
        org: tender.org || tender.organisation || null,
        deadline: tender.deadline || null,
        tender: tender,
      };

      const res = await fetch(
        SB_URL + '/rest/v1/saved_tenders?on_conflict=user_id,tender_id',
        {
          method: 'POST',
          headers: Object.assign({}, sbHeaders, { Prefer: 'resolution=merge-duplicates,return=representation' }),
          body: JSON.stringify(row),
        }
      );
      if (!res.ok) {
        const t = await res.text();
        return { statusCode: 500, headers: cors, body: JSON.stringify({ error: 'Could not save', detail: t }) };
      }
      const saved = await res.json();
      return { statusCode: 200, headers: cors, body: JSON.stringify({ saved: (saved && saved[0]) || row }) };
    }

    if (event.httpMethod === 'DELETE') {
      const qs = (event.queryStringParameters || {});
      let tenderId = qs.tender_id;
      if (!tenderId && event.body) { try { tenderId = JSON.parse(event.body).tender_id; } catch (e) { /* ignore */ } }
      tenderId = String(tenderId || '').trim();
      if (!tenderId) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'No tender to remove.' }) };

      const res = await fetch(
        SB_URL + '/rest/v1/saved_tenders?user_id=eq.' + user.id + '&tender_id=eq.' + encodeURIComponent(tenderId),
        { method: 'DELETE', headers: Object.assign({}, sbHeaders, { Prefer: 'return=minimal' }) }
      );
      if (!res.ok) {
        const t = await res.text();
        return { statusCode: 500, headers: cors, body: JSON.stringify({ error: 'Could not remove', detail: t }) };
      }
      return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true }) };
    }

    return { statusCode: 405, headers: cors, body: JSON.stringify({ error: 'Method not allowed' }) };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};
