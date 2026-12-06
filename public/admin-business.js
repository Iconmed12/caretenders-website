// Admin Business accounts: Corporate Billing applications and live accounts.
// Gold members apply to charge extra services to a monthly account; here the
// owner approves (and sets a spending limit), declines, suspends or reinstates.
// Data comes from admin-business-accounts (GET); actions POST to the same.

var _baAll = [];
var _baSearch = '';

function baEsc(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function baMoney(p) { return '£' + Math.round((p || 0) / 100).toLocaleString('en-GB'); }
function baFmt(d) {
  if (!d) return '';
  try { return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); }
  catch (e) { return ''; }
}

// Sidebar Business accounts badge: red with a count while applications are
// waiting, neutral 0 otherwise, so a new application is obvious from any screen.
function baPaintBadge(n) {
  var b = document.getElementById('sbBusiness');
  if (!b) return;
  b.textContent = n;
  if (n > 0) { b.style.background = '#dc2626'; b.style.color = '#fff'; b.style.fontWeight = '700'; }
  else { b.style.background = ''; b.style.color = ''; b.style.fontWeight = ''; }
}

async function baRefreshBadge() {
  try {
    var res = await fetch('/.netlify/functions/admin-business-accounts', { headers: adminHeaders() });
    if (!res.ok) return;
    var d = await res.json();
    baPaintBadge((d.summary && d.summary.pending) || 0);
  } catch (e) {}
}

async function loadBusinessAccounts() {
  var pend = document.getElementById('baPendingBody');
  if (pend) pend.innerHTML = '<tr><td colspan="6" style="color:var(--text-muted);padding:1.25rem 18px;">Loading...</td></tr>';
  try {
    var res = await fetch('/.netlify/functions/admin-business-accounts', { headers: adminHeaders() });
    var data = await res.json();
    if (!res.ok) throw new Error((data && data.error) || 'Failed to load');
    _baAll = (data && data.accounts) || [];
    baRenderStats((data && data.summary) || {});
    baPaintBadge((data.summary && data.summary.pending) || 0);
    baRender();
  } catch (e) {
    if (pend) pend.innerHTML = '<tr><td colspan="6" style="color:#dc2626;padding:1.25rem 18px;">Could not load: ' + baEsc(e.message) + '</td></tr>';
  }
}

function baRenderStats(s) {
  var set = function (id, v) { var el = document.getElementById(id); if (el) el.innerHTML = v; };
  set('baStatPending', s.pending || 0);
  set('baStatApproved', s.approved || 0);
  set('baStatLimit', baMoney(s.limitGranted || 0));
  set('baStatOnAccount', baMoney(s.onAccount || 0));
}

function baStatusBadge(status) {
  if (status === 'approved') return '<span class="td-badge badge-open">Active</span>';
  if (status === 'suspended') return '<span class="td-badge badge-urgent">Suspended</span>';
  if (status === 'declined') return '<span class="td-badge badge-draft">Declined</span>';
  return '<span class="td-badge badge-closing">Pending</span>';
}

function baRender() {
  var pend = document.getElementById('baPendingBody');
  var appr = document.getElementById('baApprovedBody');
  var pendWrap = document.getElementById('baPendingCard');
  if (!pend || !appr) return;

  var pending = _baAll.filter(function (a) { return a.status === 'pending'; });
  var others = _baAll.filter(function (a) { return a.status !== 'pending'; });

  // Hide the whole pending card when nothing is waiting.
  if (pendWrap) pendWrap.style.display = pending.length ? 'block' : 'none';

  pend.innerHTML = pending.map(function (a) {
    var pounds = Math.round((a.requested_limit || 0) / 100).toLocaleString('en-GB');
    var inId = 'baLimit-' + a.id;
    return '<tr>' +
      '<td><div class="td-title">' + baEsc(a.company_name || a.account_email) + '</div><div class="td-org">' + baEsc(a.account_email) + '</div></td>' +
      '<td>' + baEsc(a.company_number || '-') + '</td>' +
      '<td><div>' + baEsc(a.authorised_name || '-') + '</div><div class="td-org">' + baEsc(a.authorised_email || '') + '</div></td>' +
      '<td>' + baMoney(a.requested_limit || 0) + '</td>' +
      '<td>' + baFmt(a.applied_at) + '</td>' +
      '<td><div class="ba-limit-wrap">' +
        '<div class="ba-limit"><span>£</span><input type="text" id="' + inId + '" value="' + pounds + '"></div>' +
        '<button class="ba-btn ba-approve" onclick="baApprove(\'' + baEsc(a.id) + '\',\'' + inId + '\',this)">Approve</button>' +
        '<button class="ba-btn ba-decline" onclick="baAction(\'' + baEsc(a.id) + '\',\'decline\',this)">Decline</button>' +
      '</div></td>' +
    '</tr>';
  }).join('');

  var q = _baSearch.toLowerCase();
  var rows = others.filter(function (a) {
    if (!q) return true;
    return (a.company_name || '').toLowerCase().indexOf(q) !== -1 || (a.account_email || '').toLowerCase().indexOf(q) !== -1;
  });

  if (!rows.length) {
    appr.innerHTML = '<tr><td colspan="7" style="color:var(--text-muted);padding:1.5rem 18px;text-align:center;">No approved accounts yet.</td></tr>';
    return;
  }

  appr.innerHTML = rows.map(function (a) {
    var action = '';
    if (a.status === 'approved') {
      action = '<button class="ba-btn ba-suspend" onclick="baAction(\'' + baEsc(a.id) + '\',\'suspend\',this)">Suspend</button>';
      // Only offer "Mark settled" when there is a balance to clear.
      if ((a.outstanding || 0) > 0) action = '<button class="ba-btn ba-approve" onclick="baAction(\'' + baEsc(a.id) + '\',\'settle\',this)">Mark settled</button> ' + action;
    }
    else if (a.status === 'suspended') action = '<button class="ba-btn ba-approve" onclick="baAction(\'' + baEsc(a.id) + '\',\'reinstate\',this)">Reinstate</button>';
    else action = '<span style="color:var(--text-light);font-size:12px;">-</span>';
    return '<tr>' +
      '<td><div class="td-title">' + baEsc(a.company_name || a.account_email) + '</div><div class="td-org">' + baEsc(a.account_email) + '</div></td>' +
      '<td>' + baStatusBadge(a.status) + '</td>' +
      '<td>' + baMoney(a.spending_limit || 0) + '</td>' +
      '<td>' + baMoney(a.available || 0) + '</td>' +
      '<td>' + baMoney(a.outstanding || 0) + '</td>' +
      '<td>' + baFmt(a.approved_at) + '</td>' +
      '<td>' + action + '</td>' +
    '</tr>';
  }).join('');
}

function baFilter(v) { _baSearch = v || ''; baRender(); }

// Approve reads the limit the owner typed (pounds), converts to pence and sends.
function baApprove(id, inputId, btn) {
  var el = document.getElementById(inputId);
  var pounds = el ? Number(String(el.value).replace(/[^0-9.]/g, '')) : 0;
  if (!(pounds >= 0)) pounds = 0;
  if (pounds > 1500) {
    if (typeof showToast === 'function') showToast('Limit cannot be more than £1,500', 'error');
    else alert('Limit cannot be more than £1,500');
    return;
  }
  baAction(id, 'approve', btn, Math.round(pounds * 100));
}

async function baAction(id, action, btn, limitPence) {
  if (action === 'decline' && !confirm('Decline this Business Account application?')) return;
  if (action === 'suspend' && !confirm('Suspend this account? They will not be able to charge to account until reinstated.')) return;
  if (action === 'settle' && !confirm('Mark this account\'s outstanding balance as settled? Use this once the member has paid their invoice. It frees their available balance.')) return;

  var oldText = '';
  if (btn) { btn.disabled = true; oldText = btn.textContent; btn.textContent = '...'; }
  try {
    var payload = { id: id, action: action };
    if (action === 'approve') payload.limit = limitPence;
    var res = await fetch('/.netlify/functions/admin-business-accounts', {
      method: 'POST', headers: adminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    var d = await res.json();
    if (!res.ok) throw new Error((d && d.error) || 'failed');
    if (typeof showToast === 'function') {
      var msg = action === 'approve' ? 'Approved' : action === 'decline' ? 'Application declined' : action === 'suspend' ? 'Account suspended' : action === 'settle' ? 'Balance marked settled' : 'Account reinstated';
      showToast(msg, 'success');
    }
    loadBusinessAccounts();
  } catch (e) {
    if (typeof showToast === 'function') showToast('Error: ' + e.message, 'error'); else alert('Error: ' + e.message);
    if (btn) { btn.disabled = false; if (oldText) btn.textContent = oldText; }
  }
}
