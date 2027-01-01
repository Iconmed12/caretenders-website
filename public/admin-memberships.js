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
    var s = d.summary || {};
    mbPaintBadge((s.pending || 0));
  } catch (e) {}
}

async function loadMemberships() {
  if (typeof loadDirectAccounts === "function") loadDirectAccounts();
  var pend = document.getElementById('mbPendingBody');
  if (pend) pend.innerHTML = '<tr><td colspan="5" style="color:var(--text-muted);padding:1.25rem 18px;">Loading...</td></tr>';
  try {
    var res = await fetch('/.netlify/functions/admin-memberships', { headers: adminHeaders() });
    var data = await res.json();
    if (!res.ok) throw new Error((data && data.error) || 'Failed to load');
    _mbAll = (data && data.applications) || [];
    var s = (data && data.summary) || {};
    mbRenderStats(s);
    mbPaintBadge((s.pending || 0));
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

    // The main board stays clean: one View profile button. Every action
    // (generate invoice, record payment, approve, decline) lives in the profile.
    return '<tr>' +
      '<td><div class="td-title">' + mbEsc(a.company_name || '') + '</div><div class="td-org">' + mbEsc(a.company_number || '') + '</div></td>' +
      '<td><div>' + mbEsc(a.contact_name || '') + '</div><div class="td-org">' + mbEsc(a.email || '') + '</div></td>' +
      '<td>' + payCell + mbBaFlag(a) + '</td>' +
      '<td>' + mbFmt(a.applied_at) + '</td>' +
      '<td><div class="ba-limit-wrap">' + mbViewProfileBtn(a) + '</div></td>' +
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
    return '<tr>' +
      '<td><div class="td-title">' + mbEsc(a.company_name || '') + '</div><div class="td-org">' + mbEsc(a.email || '') + '</div></td>' +
      '<td>' + mbStatusBadge(a.status) + '</td>' +
      '<td>' + mbEsc(a.contact_name || '') + '</td>' +
      '<td>' + mbTermCell(a) + '</td>' +
      '<td><div class="ba-limit-wrap">' + mbViewProfileBtn(a) + '</div></td>' +
    '</tr>';
  }).join('');
}

function mbViewProfileBtn(a) {
  return '<button class="ba-btn ba-decline" onclick="openMemberProfile(\'' + mbEsc(a.email) + '\')">View profile</button>';
}
function mbBaFlag(a) {
  return a.business_status === 'pending'
    ? '<div class="td-badge" style="background:#e0f2fe;color:#075985;margin-top:4px;">Business Account requested</div>'
    : '';
}

// Membership column: the real term for activated members, otherwise a hint.
function mbTermCell(a) {
  var t = a.term;
  if (t && t.end) {
    var end = mbFmt(t.end);
    if (t.status === 'expired') return '<span class="td-badge badge-draft">Expired</span><div class="td-org">Ended ' + end + '</div>';
    if (t.days_left <= 30) return '<span class="td-badge badge-closing">Expiring soon</span><div class="td-org">Ends ' + end + ' (' + t.days_left + ' days)</div>';
    return '<span class="td-badge badge-open">Active</span><div class="td-org">Ends ' + end + ' (' + t.days_left + ' days)</div>';
  }
  if (a.status === 'approved') return '<span class="td-org">Not active yet</span>';
  return '<span style="color:var(--text-light);font-size:12px;">-</span>';
}

// Actions for the activated/approved rows: resend for approved, renewal flow for
// activated (Renew, or record payment / view / email on an open renewal invoice).
function mbActivatedActions(a) {
  if (a.status === 'approved') {
    return '<button class="ba-btn ba-decline" onclick="mbAction(\'' + mbEsc(a.id) + '\',\'resend\',this)">Re-send link</button>';
  }
  if (a.status !== 'activated') return '<span style="color:var(--text-light);font-size:12px;">-</span>';

  var inv = a.invoice;
  var openRenewal = inv && inv.kind === 'renewal' && inv.status !== 'paid';
  if (openRenewal) {
    var instNo = inv.status === 'part_paid' ? 2 : 1;
    var rec = inv.plan === 'monthly' ? '<span style="font-size:12px;color:var(--text-muted);">Record from Billing tab</span>' : '<button class="ba-btn ba-approve" onclick="mbRecordPayment(\'' + mbEsc(inv.id) + '\',' + instNo + ',this)">Record payment</button>';
    var view = '<button class="ba-btn ba-decline" onclick="mbViewInvoice(\'' + mbEsc(inv.id) + '\',\'' + mbEsc(inv.view_token) + '\')">View invoice</button>';
    var mail = instNo === 1 ? '<button class="ba-btn ba-decline" onclick="mbEmailInvoice(\'' + mbEsc(inv.id) + '\',this)">Email to client</button>' : '';
    return rec + view + mail;
  }
  return '<button class="ba-btn ba-decline" onclick="mbRenew(\'' + mbEsc(a.id) + '\',this)">Renew</button>';
}

function mbFilter(v) { _mbSearch = v || ''; mbRender(); }

// Copy the activation link to the clipboard and show it, so the owner can always
// hand it to the member even if the email did not arrive.
function mbShowActivationLink(link, emailed) {
  try { if (navigator.clipboard) navigator.clipboard.writeText(link); } catch (e) {}
  var note = emailed
    ? 'Activation link (also emailed, and copied to your clipboard). Share it manually if the member cannot find the email:'
    : 'Email did not send. Here is the activation link (copied to your clipboard). Send it to the member so they can set their password:';
  try { window.prompt(note, link); } catch (e) {}
}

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
    if ((action === 'approve' || action === 'resend') && d.link) mbShowActivationLink(d.link, d.emailed);
    loadMemberships(); if (typeof mpRefresh === 'function') mpRefresh();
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

// Generate invoice: opens a simple confirm modal. One model now: the annual Cana
// Gold invoice (2,500, 12 months) billed monthly by card. Serves a new membership
// and a renewal (kind differs; the renewal just raises a fresh annual invoice).
var _invGenAppId = null, _invGenBtn = null, _invGenKind = 'membership';

function invSetGenTitle(t) { var el = document.getElementById('invGenTitle'); if (el) el.textContent = t; }
function invSetGenText(t) { var el = document.getElementById('invGenText'); if (el) el.textContent = t; }

function mbGenerateInvoice(appId, btn) {
  _invGenAppId = appId; _invGenBtn = btn; _invGenKind = 'membership';
  invSetGenTitle('Generate membership invoice');
  invSetGenText('Annual Cana Gold invoice: \u00a32,500, scheduled as 11 instalments of \u00a3208.33 and a final instalment of \u00a3208.37.');
  var ov = document.getElementById('invGenOverlay'); if (ov) ov.classList.add('open');
}

function mbRenew(appId, btn) {
  _invGenAppId = appId; _invGenBtn = btn; _invGenKind = 'renewal';
  invSetGenTitle('Renew membership (new invoice)');
  invSetGenText('Fresh annual Cana Gold invoice: \u00a32,500, scheduled as 11 instalments of \u00a3208.33 and a final instalment of \u00a3208.37. Term extends on first payment.');
  var ov = document.getElementById('invGenOverlay'); if (ov) ov.classList.add('open');
}
function invGenClose() { var ov = document.getElementById('invGenOverlay'); if (ov) ov.classList.remove('open'); }
async function invGenDo() {
  var appId = _invGenAppId, btn = _invGenBtn, kind = _invGenKind;
  invGenClose();
  try {
    var d = await mbInvoicePost({ action: 'generate', application_id: appId, kind: kind }, btn);
    var num = d.invoice ? d.invoice.invoice_number : '';
    var msg = (kind === 'renewal')
      ? 'Renewal invoice ' + num + ' created. Email it to the member; their term extends when the first payment is recorded.'
      : 'Invoice ' + num + ' created. You can now email it to the client.';
    if (typeof showToast === 'function') showToast(msg, 'success');
    loadMemberships(); if (typeof mpRefresh === 'function') mpRefresh();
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
    loadMemberships(); if (typeof mpRefresh === 'function') mpRefresh();
  } catch (e) { if (typeof showToast === 'function') showToast('Error: ' + e.message, 'error'); else alert('Error: ' + e.message); }
}

// Record payment: opens the in-app modal (no native prompt) to capture the reference.
var _invPayInvId = null, _invPayInst = 1, _invPayBtn = null, _invPayBusy = false;

function mbRecordPayment(invId, instNo, btn, plan, amount) {
  if (_invPayBusy) return;
  _invPayInvId = invId; _invPayInst = Number(instNo); _invPayBtn = btn;
  var pl = (plan === 'full' || plan === 'monthly') ? plan : 'half';
  var ref = document.getElementById('invPayRef'); if (ref) ref.value = '';
  var dt = document.getElementById('invPayDate'); if (dt) dt.value = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());
  var t = document.getElementById('invPayTitle'); var s = document.getElementById('invPaySub');
  if (pl === 'full') {
    if (t) t.textContent = 'Record payment';
    if (s) s.textContent = 'Log the full payment for this invoice. Once recorded you can approve the member.';
  } else if (pl === 'monthly') {
    if (t) t.textContent = 'Record monthly payment';
    if (s) s.textContent = 'Record money received for instalment ' + _invPayInst + ' of 12' + (amount ? ' (' + '\u00a3' + (amount/100).toFixed(2) + ')' : '') + '. This does not charge the customer.';
  } else {
    if (t) t.textContent = _invPayInst === 2 ? 'Record final payment' : 'Record first payment';
    if (s) s.textContent = _invPayInst === 2
      ? 'Log the second (final) 50% for this invoice.'
      : 'Log the first 50% for this invoice. Once recorded you can approve the member.';
  }
  var ov = document.getElementById('invPayOverlay'); if (ov) ov.classList.add('open');
}
function invPayClose() { var ov = document.getElementById('invPayOverlay'); if (ov) ov.classList.remove('open'); }
async function invPayDo() {
  if (_invPayBusy || !_invPayInvId) return;
  var invId = _invPayInvId, inst = _invPayInst, btn = _invPayBtn;
  var refEl = document.getElementById('invPayRef');
  var ref = refEl ? refEl.value : '';
  var dtEl = document.getElementById('invPayDate');
  var paidOn = dtEl ? dtEl.value : '';
  if (!ref.trim() || !paidOn) { if (typeof showToast === 'function') showToast('Enter the receipt date and unique payment reference.', 'error'); return; }
  _invPayBusy = true;
  var confirmBtn = document.getElementById('invPayConfirm');
  if (confirmBtn) confirmBtn.disabled = true;
  try {
    var d = await mbInvoicePost({ action: 'record_payment', invoice_id: invId, instalment_no: inst, reference: ref, paid_on: paidOn }, btn);
    invPayClose();
    _invPayInvId = null;
    var msg = d.duplicate ? 'This payment was already recorded.' : d.status === 'paid' ? 'Payment recorded. Invoice is now paid in full.' : 'Payment recorded.';
    if (typeof showToast === 'function') showToast(msg, 'success');
    loadMemberships(); if (typeof mpRefresh === 'function') mpRefresh();
  } catch (e) { if (typeof showToast === 'function') showToast('Error: ' + e.message, 'error'); else alert('Error: ' + e.message); } finally { _invPayBusy = false; if (confirmBtn) confirmBtn.disabled = false; }
}

