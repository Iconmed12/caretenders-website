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
    var inv = a.invoice || null;
    var paid = (a.payment_status === 'paid'); // first instalment recorded = clear to approve

    // Payment column: where this application sits in the invoice/payment flow.
    var payCell;
    if (!inv) {
      payCell = '<span class="td-badge badge-closing">No invoice yet</span>';
    } else {
      var b = inv.status === 'paid' ? '<span class="td-badge badge-open">Paid in full</span>'
        : inv.status === 'part_paid' ? '<span class="td-badge badge-new">Part paid</span>'
        : '<span class="td-badge badge-closing">Invoice sent</span>';
      payCell = b + '<div class="td-org">' + mbEsc(inv.invoice_number) + '</div>';
    }

    // Actions follow the flow: generate invoice, record payment, then approve.
    var actions;
    if (!inv) {
      actions = '<button class="ba-btn ba-approve" onclick="mbGenerateInvoice(\'' + id + '\',this)">Generate invoice</button>';
    } else {
      var view = '<button class="ba-btn ba-decline" onclick="mbViewInvoice(\'' + mbEsc(inv.id) + '\',\'' + mbEsc(inv.view_token) + '\')">View invoice</button>';
      var mail = '<button class="ba-btn ba-decline" onclick="mbEmailInvoice(\'' + mbEsc(inv.id) + '\',this)">Email to client</button>';
      if (paid) {
        var rec2 = (inv.status !== 'paid')
          ? '<button class="ba-btn ba-decline" onclick="mbRecordPayment(\'' + mbEsc(inv.id) + '\',2,this)">Record 2nd payment</button>' : '';
        actions = '<button class="ba-btn ba-approve" onclick="mbAction(\'' + id + '\',\'approve\',this)">Approve and invite</button>' + view + rec2;
      } else {
        actions = '<button class="ba-btn ba-approve" onclick="mbRecordPayment(\'' + mbEsc(inv.id) + '\',1,this)">Record payment</button>' + view + mail;
      }
    }

    return '<tr>' +
      '<td><div class="td-title">' + mbEsc(a.company_name || '') + '</div><div class="td-org">' + mbEsc(a.company_number || '') + '</div></td>' +
      '<td><div>' + mbEsc(a.contact_name || '') + '</div><div class="td-org">' + mbEsc(a.email || '') + '</div></td>' +
      '<td>' + payCell + '</td>' +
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

// ---- Invoicing -----------------------------------------------------------

async function mbInvoicePost(payload, btn) {
  var oldText = '';
  if (btn) { btn.disabled = true; oldText = btn.textContent; btn.textContent = '...'; }
  try {
    var res = await fetch('/.netlify/functions/admin-invoice', {
      method: 'POST', headers: adminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    var d = await res.json();
    if (!res.ok) throw new Error((d && d.error) || 'failed');
    return d;
  } catch (e) {
    if (btn) { btn.disabled = false; if (oldText) btn.textContent = oldText; }
    throw e;
  }
}

async function mbGenerateInvoice(appId, btn) {
  var ans = prompt('Generate the membership invoice.\n\nWhen is the second half (50%) due?\nType 3 for 3 months, or 6 for 6 months.', '6');
  if (ans === null) return;
  var split = (String(ans).trim() === '3') ? 3 : 6;
  try {
    var d = await mbInvoicePost({ action: 'generate', application_id: appId, split_months: split }, btn);
    if (typeof showToast === 'function') showToast('Invoice ' + (d.invoice ? d.invoice.invoice_number : '') + ' created. You can now email it to the client.', 'success');
    loadMemberships();
  } catch (e) { if (typeof showToast === 'function') showToast('Error: ' + e.message, 'error'); else alert('Error: ' + e.message); }
}

function mbViewInvoice(invId, token) {
  window.open('/invoice.html?id=' + encodeURIComponent(invId) + '&t=' + encodeURIComponent(token), '_blank');
}

async function mbEmailInvoice(invId, btn) {
  if (!confirm('Email this invoice to the client now?')) return;
  try {
    var d = await mbInvoicePost({ action: 'email', invoice_id: invId }, btn);
    if (typeof showToast === 'function') showToast(d.emailed ? 'Invoice emailed to the client.' : 'Could not send email (check Resend key).', d.emailed ? 'success' : 'error');
    loadMemberships();
  } catch (e) { if (typeof showToast === 'function') showToast('Error: ' + e.message, 'error'); else alert('Error: ' + e.message); }
}

async function mbRecordPayment(invId, instNo, btn) {
  var which = instNo === 2 ? 'second (final)' : 'first';
  var ref = prompt('Record the ' + which + ' payment received.\n\nBank or payment reference (optional):', '');
  if (ref === null) return;
  try {
    var d = await mbInvoicePost({ action: 'record_payment', invoice_id: invId, instalment_no: instNo, reference: ref }, btn);
    var msg = d.status === 'paid' ? 'Payment recorded. Invoice is now paid in full.' : 'Payment recorded. You can now approve and invite the member.';
    if (typeof showToast === 'function') showToast(msg, 'success');
    loadMemberships();
  } catch (e) { if (typeof showToast === 'function') showToast('Error: ' + e.message, 'error'); else alert('Error: ' + e.message); }
}
