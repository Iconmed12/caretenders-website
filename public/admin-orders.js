// Admin Orders screen: lists every bid generated (from cana_jobs), with a
// reference, customer, tender, date/time and status, plus simple volume metrics.

var _ordAll = [];
var _ordReviews = {};        // key "email|tender_id" -> latest review_charges row
var _ordReviewsByRef = {};   // key order ref (CANA-xxxx) -> latest review_charges row
var _ordReviewsOnly = false; // "Reviews only" filter

function ordEsc(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function ordReviewKey(email, tenderId) { return String(email || '').toLowerCase() + '|' + String(tenderId || ''); }

// Find the review for an order. Match on the order REFERENCE first (web reviews
// store the order ref in stripe_payment_intent, so this is the reliable join and
// matches what the team reads off the email), then fall back to email + tender.
function ordReviewFor(o) {
  var byRef = o && o.ref ? _ordReviewsByRef[String(o.ref).toUpperCase()] : null;
  return byRef || _ordReviews[ordReviewKey(o.client_email, o.tender_id)];
}

// The review chip shown next to an order's status, when a paid review was
// requested for that bid. No price is shown to members anywhere in the app; this
// admin view is where the money and the retry live.
function ordReviewChip(rv) {
  var money = '£' + Math.round((rv.amount || 0) / 100);
  var st = String(rv.status || '').toLowerCase();
  var c;
  if (st === 'paid') c = { t: 'Review ' + money + ' · Paid', bg: '#e1f7fa', fg: '#0891a3' };
  else if (st === 'settled') c = { t: 'Review ' + money + ' · Settled', bg: '#dcfce7', fg: '#166534' };
  else if (st === 'on_account') c = { t: 'Review ' + money + ' · On account', bg: '#e0f2fe', fg: '#075985' };
  else if (st === 'failed') c = { t: 'Review ' + money + ' · Payment failed', bg: '#fee2e2', fg: '#991b1b' };
  else c = { t: 'Review ' + money + ' · Pending', bg: '#fef9c3', fg: '#854d0e' };
  var chip = '<span style="background:' + c.bg + ';color:' + c.fg + ';font-size:0.72rem;font-weight:700;padding:3px 10px;border-radius:999px;white-space:nowrap;">' + ordEsc(c.t) + '</span>';
  if (st === 'failed') {
    chip += '<button onclick="retryReviewCharge(\'' + ordEsc(rv.id) + '\',this)" style="background:#0B1929;border:none;color:#fff;font-size:0.72rem;font-weight:700;padding:5px 11px;border-radius:8px;white-space:nowrap;cursor:pointer;"><i class="ti ti-refresh" style="font-size:12px;vertical-align:-2px;margin-right:2px;"></i>Retry</button>';
  }
  return chip;
}

// Keep the most recent review per key; a paid one always wins over an older
// failed/pending so a settled bid does not show as outstanding.
function ordKeepReview(map, key, r) {
  var prev = map[key];
  if (!prev) { map[key] = r; return; }
  // 'paid' and 'settled' are final states and always win over pending/on_account.
  var finals = { paid: 1, settled: 1 };
  if (finals[r.status] && !finals[prev.status]) { map[key] = r; return; }
  if (finals[prev.status]) return;
  if (new Date(r.created_at) > new Date(prev.created_at)) map[key] = r;
}

async function ordLoadReviews() {
  _ordReviews = {};
  _ordReviewsByRef = {};
  try {
    var res = await fetch('/.netlify/functions/admin-review-charges', { headers: adminHeaders() });
    if (!res.ok) return;
    var d = await res.json();
    (d && d.charges || []).forEach(function (r) {
      ordKeepReview(_ordReviews, ordReviewKey(r.email, r.tender_id), r);
      var ref = String(r.stripe_payment_intent || '');
      if (/^CANA-/i.test(ref)) ordKeepReview(_ordReviewsByRef, ref.toUpperCase(), r);
    });
  } catch (e) { /* reviews are a nice-to-have; orders still render without them */ }
}

async function retryReviewCharge(id, btn) {
  if (btn) { btn.disabled = true; btn.textContent = '...'; }
  try {
    var res = await fetch('/.netlify/functions/admin-retry-review-charge', {
      method: 'POST', headers: adminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ id: id })
    });
    var d = await res.json();
    if (!res.ok) throw new Error(d && d.error || 'failed');
    if (typeof showToast === 'function') showToast(d.message || (d.status === 'paid' ? 'Payment taken' : 'Could not take payment'), d.status === 'paid' ? 'success' : 'error');
    else alert(d.message || '');
    loadOrders();
  } catch (e) {
    if (typeof showToast === 'function') showToast('Error: ' + e.message, 'error'); else alert('Error: ' + e.message);
    if (btn) { btn.disabled = false; btn.textContent = 'Retry'; }
  }
}

function ordSetReviewFilter(on) {
  _ordReviewsOnly = !!on;
  var a = document.getElementById('ord-filter-all');
  var r = document.getElementById('ord-filter-rev');
  if (a) a.className = 'ti-tab' + (on ? '' : ' active');
  if (r) r.className = 'ti-tab' + (on ? ' active' : '');
  renderOrders();
}

function ordFmt(d) {
  if (!d) return '';
  try { return new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  catch (e) { return d; }
}

function ordStatusChip(status) {
  var s = String(status || '').toLowerCase();
  var c;
  if (s === 'complete') c = { t: 'Sent', bg: '#dcfce7', fg: '#166534' };
  else if (s === 'error') c = { t: 'Error', bg: '#fee2e2', fg: '#991b1b' };
  else c = { t: (status || 'Processing'), bg: '#fef9c3', fg: '#854d0e' };
  return '<span style="background:' + c.bg + ';color:' + c.fg + ';font-size:0.72rem;font-weight:700;padding:3px 10px;border-radius:999px;white-space:nowrap;">' + ordEsc(c.t) + '</span>';
}

function ordIsManager() { return window._adminRole === 'owner' || window._adminRole === 'manager'; }

async function loadGenControl() {
  var box = document.getElementById('gen-control');
  if (!box) return;
  // Pausing generation and changing the AI budget is manager/owner only. Staff
  // do not see this control at all (and the server enforces it too).
  if (!ordIsManager()) { box.style.display = 'none'; return; }
  box.style.display = 'flex';
  try {
    var res = await fetch('/.netlify/functions/generation-control', { headers: adminHeaders() });
    var d = await res.json();
    if (!res.ok) throw new Error(d && d.error || 'failed');
    var spent = ((d.spent_today_pennies || 0) / 100).toFixed(2);
    var budgetPounds = Math.round((d.daily_budget_pennies || 0) / 100);
    var paused = d.paused === true;
    box.innerHTML =
      '<div>' +
        '<div style="font-size:0.9rem;font-weight:700;color:' + (paused ? '#b91c1c' : '#166534') + ';">' +
          (paused ? '⏸ Generation is PAUSED' : '▶ Generation is running') + '</div>' +
        '<div style="font-size:0.8rem;color:var(--text-muted);margin-top:2px;">Estimated AI spend today: £' + spent + ' of £' + budgetPounds + ' daily budget</div>' +
      '</div>' +
      '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
        '<label style="font-size:0.8rem;color:var(--text-muted);">Daily budget £</label>' +
        '<input id="gen-budget" type="number" min="0" step="10" value="' + budgetPounds + '" style="width:90px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-family:inherit;font-size:0.84rem;">' +
        '<button onclick="saveBudget()" style="border:1px solid var(--border);background:#fff;color:var(--text);font-weight:600;font-size:0.84rem;padding:8px 14px;border-radius:8px;cursor:pointer;">Save</button>' +
        '<button onclick="toggleGeneration(' + (paused ? 'false' : 'true') + ')" style="border:none;color:#fff;font-weight:700;font-size:0.84rem;padding:9px 18px;border-radius:8px;cursor:pointer;background:' + (paused ? '#166534' : '#dc2626') + ';">' +
          (paused ? 'Resume generation' : 'Pause all generation') + '</button>' +
      '</div>';
  } catch (e) {
    box.innerHTML = '<div style="font-size:0.82rem;color:#dc2626;">Could not load generation status: ' + ordEsc(e.message) + '</div>';
  }
}

async function saveBudget() {
  var inp = document.getElementById('gen-budget');
  if (!inp) return;
  var pounds = parseInt(inp.value, 10);
  if (isNaN(pounds) || pounds < 0) { if (typeof showToast === 'function') showToast('Enter a valid budget', 'error'); return; }
  try {
    var res = await fetch('/.netlify/functions/generation-control', {
      method: 'POST', headers: adminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ dailyBudgetPennies: pounds * 100 })
    });
    var d = await res.json();
    if (!res.ok) throw new Error(d && d.error || 'failed');
    if (typeof showToast === 'function') showToast('Daily budget set to £' + pounds, 'success');
    loadGenControl();
  } catch (e) {
    if (typeof showToast === 'function') showToast('Error: ' + e.message, 'error'); else alert('Error: ' + e.message);
  }
}

async function toggleGeneration(pause) {
  if (pause && !confirm('Pause ALL bid generation? Customers will not receive documents until you resume. Use this only if costs are spiking or you suspect abuse.')) return;
  try {
    var res = await fetch('/.netlify/functions/generation-control', {
      method: 'POST', headers: adminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ paused: !!pause })
    });
    var d = await res.json();
    if (!res.ok) throw new Error(d && d.error || 'failed');
    if (typeof showToast === 'function') showToast(pause ? 'Generation paused' : 'Generation resumed', 'success');
    loadGenControl();
  } catch (e) {
    if (typeof showToast === 'function') showToast('Error: ' + e.message, 'error'); else alert('Error: ' + e.message);
  }
}

async function loadOrders() {
  loadGenControl();
  var list = document.getElementById('ord-list');
  if (list) list.innerHTML = '<div style="color:var(--text-muted);font-size:0.85rem;padding:1rem;">Loading...</div>';
  try {
    var res = await fetch('/.netlify/functions/get-orders', { headers: adminHeaders() });
    var data = await res.json();
    if (!res.ok) throw new Error((data && data.error) || 'Failed to load');
    _ordAll = (data && data.orders) || [];
    await ordLoadReviews();
    ordUpdateStats();
    renderOrders();
  } catch (e) {
    if (list) list.innerHTML = '<div style="color:#dc2626;font-size:0.85rem;padding:1rem;">Could not load orders: ' + ordEsc(e.message) + '</div>';
  }
}

function ordUpdateStats() {
  var now = Date.now();
  var day = 24 * 3600 * 1000;
  function since(ms) { return _ordAll.filter(function (o) { return o.created_at && (now - new Date(o.created_at).getTime()) <= ms; }).length; }
  var elToday = document.getElementById('ord-today'); if (elToday) elToday.textContent = since(day);
  var elWeek = document.getElementById('ord-week'); if (elWeek) elWeek.textContent = since(7 * day);
  var elMonth = document.getElementById('ord-month'); if (elMonth) elMonth.textContent = since(30 * day);
  var elTotal = document.getElementById('ord-total'); if (elTotal) elTotal.textContent = _ordAll.length;
  var badge = document.getElementById('sbOrders'); if (badge) badge.textContent = _ordAll.length;
}

function renderOrders() {
  var list = document.getElementById('ord-list');
  var empty = document.getElementById('ord-empty');
  if (!list) return;
  var q = (document.getElementById('ord-search') || {}).value || '';
  q = q.trim().toLowerCase();
  var rows = !q ? _ordAll : _ordAll.filter(function (o) {
    return (o.ref + ' ' + o.client_name + ' ' + o.client_email + ' ' + o.tender_title + ' ' + o.org).toLowerCase().indexOf(q) !== -1;
  });
  if (_ordReviewsOnly) {
    rows = rows.filter(function (o) { return !!ordReviewFor(o); });
  }
  if (!rows.length) { list.innerHTML = ''; if (empty) empty.style.display = 'block'; return; }
  if (empty) empty.style.display = 'none';

  list.innerHTML = rows.map(function (o) {
    var rv = ordReviewFor(o);
    return '<div style="background:#fff;border-radius:10px;box-shadow:var(--card-shadow);padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;">' +
      '<div style="min-width:0;">' +
        '<div style="font-size:0.9rem;font-weight:600;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + ordEsc(o.tender_title) + '</div>' +
        '<div style="font-size:0.76rem;color:var(--text-muted);margin-top:2px;">' +
          '<span style="font-family:monospace;color:#0ea5b7;">' + ordEsc(o.ref) + '</span> &middot; ' +
          ordEsc(o.client_name || o.client_email || 'Customer') + ' &middot; ' + ordFmt(o.created_at) +
        '</div>' +
      '</div>' +
      '<div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">' +
        (rv ? ordReviewChip(rv) : '') +
        ordStatusChip(o.status) +
      '</div>' +
    '</div>';
  }).join('');
}
