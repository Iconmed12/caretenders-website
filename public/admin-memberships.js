// Admin Memberships: Cana Gold applications. Approve to email the applicant a
// secure activation link (they set a password and are provisioned as Gold),
// decline, or re-send the link. Data from admin-memberships (GET); actions POST.

var _mbAll = [];
var _mbSearch = '';

function mbEsc(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function mbFmt(d) {
  if (!d) return '';
  try { return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); }
  catch (e) { return ''; }
}

function mbPaintBadge(n) {
  var b = document.getElementById('sbMemberships');
  if (!b) return;
  b.textContent = n;
  if (n > 0) { b.style.background = '#dc2626'; b.style.color = '#fff'; b.style.fontWeight = '700'; }
  else { b.style.background = ''; b.style.color = ''; b.style.fontWeight = ''; }
}

async function mbRefreshBadge() {
  try {
    var res = await fetch('/.netlify/functions/admin-memberships', { headers: adminHeaders() });
    if (!res.ok) return;
    var d = await res.json();
    mbPaintBadge((d.summary && d.summary.pending) || 0);
  } catch (e) {}
}

async function loadMemberships() {
  var pend = document.getElementById('mbPendingBody');
  if (pend) pend.innerHTML = '<tr><td colspan="5" style="color:var(--text-muted);padding:1.25rem 18px;">Loading...</td></tr>';
  try {
    var res = await fetch('/.netlify/functions/admin-memberships', { headers: adminHeaders() });
    var data = await res.json();
    if (!res.ok) throw new Error((data && data.error) || 'Failed to load');
    _mbAll = (data && data.applications) || [];
    mbRenderStats((data && data.summary) || {});
    mbPaintBadge((data.summary && data.summary.pending) || 0);
    mbRender();
  } catch (e) {
    if (pend) pend.innerHTML = '<tr><td colspan="5" style="color:#dc2626;padding:1.25rem 18px;">Could not load: ' + mbEsc(e.message) + '</td></tr>';
  }
}

function mbRenderStats(s) {
  var set = function (id, v) { var el = document.getElementById(id); if (el) el.textContent = v; };
  set('mbStatPending', s.pending || 0);
  set('mbStatApproved', s.approved || 0);
  set('mbStatActivated', s.activated || 0);
}

function mbStatusBadge(status) {
  if (status === 'activated') return '<span class="td-badge badge-open">Activated</span>';
  if (status === 'approved') return '<span class="td-badge badge-new">Invite sent</span>';
  if (status === 'declined') return '<span class="td-badge badge-draft">Declined</span>';
  return '<span class="td-badge badge-closing">Pending</span>';
}

function mbRender() {
  var pend = document.getElementById('mbPendingBody');
  var other = document.getElementById('mbOtherBody');
  var pendWrap = document.getElementById('mbPendingCard');
  if (!pend || !other) return;

  var pending = _mbAll.filter(function (a) { return a.status === 'pending'; });
  var rest = _mbAll.filter(function (a) { return a.status !== 'pending'; });

  if (pendWrap) pendWrap.style.display = pending.length ? 'block' : 'none';

  pend.innerHTML = pending.map(function (a) {
    var id = mbEsc(a.id);
    var paid = (a.payment_status === 'paid');
    var payBadge = paid
      ? '<span class="td-badge badge-open">Paid</span>'
      : '<span class="td-badge badge-closing">Unpaid</span>';
    // Approve (which sends the activation link) is only offered once the invoice
    // is marked paid. Until then the only money-safe action is to mark it paid.
    var actions = paid
      ? '<button class="ba-btn ba-approve" onclick="mbAction(\'' + id + '\',\'approve\',this)">Approve and invite</button>' +
        '<button class="ba-btn ba-decline" onclick="mbAction(\'' + id + '\',\'mark_unpaid\',this)">Mark unpaid</button>'
      : '<button class="ba-btn ba-approve" onclick="mbAction(\'' + id + '\',\'mark_paid\',this)">Mark as paid</button>';
    return '<tr>' +
      '<td><div class="td-title">' + mbEsc(a.company_name || '') + '</div><div class="td-org">' + mbEsc(a.company_number || '') + '</div></td>' +
      '<td><div>' + mbEsc(a.contact_name || '') + '</div><div class="td-org">' + mbEsc(a.email || '') + '</div></td>' +
      '<td>' + payBadge + (a.payment_ref ? '<div class="td-org">' + mbEsc(a.payment_ref) + '</div>' : '') + '</td>' +
      '<td>' + mbFmt(a.applied_at) + '</td>' +
      '<td><div class="ba-limit-wrap">' +
        actions +
        '<button class="ba-btn ba-decline" onclick="mbAction(\'' + id + '\',\'decline\',this)">Decline</button>' +
      '</div></td>' +
    '</tr>';
  }).join('');

  var q = _mbSearch.toLowerCase();
  var rows = rest.filter(function (a) {
    if (!q) return true;
    return (a.company_name || '').toLowerCase().indexOf(q) !== -1 || (a.email || '').toLowerCase().indexOf(q) !== -1;
  });

  if (!rows.length) {
    other.innerHTML = '<tr><td colspan="5" style="color:var(--text-muted);padding:1.5rem 18px;text-align:center;">Nothing here yet.</td></tr>';
    return;
  }

  other.innerHTML = rows.map(function (a) {
    var action = '';
    if (a.status === 'approved') action = '<button class="ba-btn ba-decline" onclick="mbAction(\'' + mbEsc(a.id) + '\',\'resend\',this)">Re-send link</button>';
    else action = '<span style="color:var(--text-light);font-size:12px;">-</span>';
    return '<tr>' +
      '<td><div class="td-title">' + mbEsc(a.company_name || '') + '</div><div class="td-org">' + mbEsc(a.email || '') + '</div></td>' +
      '<td>' + mbStatusBadge(a.status) + '</td>' +
      '<td>' + mbEsc(a.contact_name || '') + '</td>' +
      '<td>' + mbFmt(a.approved_at || a.activated_at) + '</td>' +
      '<td>' + action + '</td>' +
    '</tr>';
  }).join('');
}

function mbFilter(v) { _mbSearch = v || ''; mbRender(); }

async function mbAction(id, action, btn) {
  if (action === 'decline' && !confirm('Decline this membership application?')) return;
  if (action === 'resend' && !confirm('Send a fresh activation link to this applicant?')) return;
  if (action === 'approve' && !confirm('Approve this application and email the activation link now?')) return;
  if (action === 'mark_unpaid' && !confirm('Mark this application as unpaid again? Approval will be blocked until it is marked paid.')) return;

  var payload = { id: id, action: action };
  if (action === 'mark_paid') {
    var ref = prompt('Payment received. Invoice or bank reference (optional):', '');
    if (ref === null) return; // cancelled
    payload.payment_ref = ref;
  }

  var oldText = '';
  if (btn) { btn.disabled = true; oldText = btn.textContent; btn.textContent = '...'; }
  try {
    var res = await fetch('/.netlify/functions/admin-memberships', {
      method: 'POST', headers: adminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    var d = await res.json();
    if (!res.ok) throw new Error((d && d.error) || 'failed');
    if (typeof showToast === 'function') {
      var msg = action === 'decline' ? 'Application declined'
        : (d.emailed ? 'Approved, activation link sent' : 'Approved (email not sent, check Resend key)');
      if (action === 'resend') msg = d.emailed ? 'Activation link re-sent' : 'Could not send email (check Resend key)';
      if (action === 'mark_paid') msg = 'Marked as paid. You can now approve and invite.';
      if (action === 'mark_unpaid') msg = 'Marked as unpaid. Approval is blocked until paid.';
      showToast(msg, d.emailed === false && action !== 'decline' && action !== 'mark_paid' && action !== 'mark_unpaid' ? 'error' : 'success');
    }
    loadMemberships();
  } catch (e) {
    if (typeof showToast === 'function') showToast('Error: ' + e.message, 'error'); else alert('Error: ' + e.message);
    if (btn) { btn.disabled = false; if (oldText) btn.textContent = oldText; }
  }
}
