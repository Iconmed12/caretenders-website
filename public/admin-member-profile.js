// Member profile slide-over for the Memberships board. "View profile" on any row
// opens this panel, which pulls the member's full record from admin-member-profile
// and shows it across five tabs: Overview, Billing, Business Account, Team,
// Activity. Billing reuses the invoice/payment actions from admin-memberships.js;
// Business Account approve/decline call admin-business-accounts.

var _mp = null;          // the loaded profile
var _mpEmail = '';       // whose profile is open
var _mpTab = 'overview';

function mpEsc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function mpMoney(pence) { return '£' + ((pence || 0) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function mpDate(d) { if (!d) return ''; try { return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London' }); } catch (e) { return ''; } }
function mpAddMonths(d, n) {
  if (!d) return null;
  var dt = new Date(d);
  if (isNaN(dt.getTime())) return null;
  var date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(dt).split('-').map(Number);
  var target = new Date(Date.UTC(date[0], date[1] - 1 + n, 1));
  var last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(date[2], last));
  return target.toISOString().slice(0, 10);
}
function mpSchedule(iv, payments) {
  var first = payments.find(function (p) { return p.instalment_no === 1 && !p.voided_at; });
  var anchor = iv.due_on || (first && first.paid_at);
  var base = Math.floor(iv.amount_total / 12);
  return Array.from({length:12}, function (_, i) {
    var number = i + 1;
    var amount = number === 12 ? iv.amount_total - base * 11 : base;
    var receipts = payments.filter(function(p) { return !p.voided_at && p.instalment_no === number; });
    var paid = receipts.reduce(function(t,p) { return t + (p.amount || 0); }, 0);
    return { number:number, due:mpAddMonths(anchor,i), amount:amount, paid:paid,
      received:receipts.map(function(p) { return mpDate(p.paid_at); }).join(', ') };
  });
}
function mpInitials(name, email) {
  var s = (name || email || '?').trim();
  var parts = s.split(/\s+/);
  return ((parts[0] || '')[0] || '' ) + ((parts[1] || '')[0] || '');
}

async function openMemberProfile(email) {
  _mpEmail = (email || '').toLowerCase();
  _mpTab = 'overview';
  var ov = document.getElementById('mpOverlay'); if (ov) ov.classList.add('open');
  var body = document.getElementById('mpBody'); if (body) body.innerHTML = '<p style="color:var(--text-muted);padding:1rem 0;">Loading profile...</p>';
  var head = document.getElementById('mpHead'); if (head) head.innerHTML = '';
  var tabs = document.getElementById('mpTabs'); if (tabs) tabs.innerHTML = '';
  try {
    var res = await fetch('/.netlify/functions/admin-member-profile?email=' + encodeURIComponent(_mpEmail), { headers: adminHeaders() });
    var d = await res.json();
    if (!res.ok) throw new Error((d && d.error) || 'Failed to load');
    _mp = d;
    mpRenderHead(); mpRenderTabs(); mpRenderBody();
  } catch (e) {
    if (body) body.innerHTML = '<p style="color:#dc2626;padding:1rem 0;">Could not load profile: ' + mpEsc(e.message) + '</p>';
  }
}

function closeMemberProfile() { var ov = document.getElementById('mpOverlay'); if (ov) ov.classList.remove('open'); }

// Re-fetch and re-render while keeping the open tab (after an action).
async function mpRefresh() {
  var ov = document.getElementById('mpOverlay');
  if (!ov || !ov.classList.contains('open') || !_mpEmail) return;
  try {
    var res = await fetch('/.netlify/functions/admin-member-profile?email=' + encodeURIComponent(_mpEmail), { headers: adminHeaders() });
    var d = await res.json();
    if (!res.ok) return;
    _mp = d;
    mpRenderHead(); mpRenderTabs(); mpRenderBody();
  } catch (e) {}
}

function mpRenderHead() {
  var head = document.getElementById('mpHead');
  if (!head || !_mp) return;
  var app = _mp.application || {};
  var company = app.company_name || (_mp.profile && _mp.profile.company_name) || _mp.email;
  var contact = app.contact_name || '';
  var pills = '';
  if (_mp.plan) pills += '<span class="mp-pill mp-pill-gold">' + mpEsc(_mp.plan.charAt(0).toUpperCase() + _mp.plan.slice(1)) + ' member</span>';
  if (_mp.term) {
    if (_mp.term.status === 'cancelled') pills += '<span class="mp-pill mp-pill-grey">Cancelled</span>';
    else if (_mp.term.status === 'suspended') pills += '<span class="mp-pill mp-pill-red">Suspended &middot; late payment</span>';
    else if (_mp.term.status === 'expired') pills += '<span class="mp-pill mp-pill-red">Expired</span>';
    else if (_mp.term.days_left <= 30) pills += '<span class="mp-pill mp-pill-amber">Active &middot; ' + _mp.term.days_left + ' days</span>';
    else pills += '<span class="mp-pill mp-pill-green">Active &middot; ' + _mp.term.days_left + ' days</span>';
  } else if (app.status) {
    pills += '<span class="mp-pill mp-pill-grey">' + mpEsc(app.status) + '</span>';
  }
  head.innerHTML =
    '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">' +
      '<div style="display:flex;gap:12px;align-items:center;">' +
        '<div class="mp-avatar">' + mpEsc(mpInitials(company, _mp.email).toUpperCase()) + '</div>' +
        '<div><div style="font-weight:600;font-size:17px;">' + mpEsc(company) + '</div>' +
        '<div style="font-size:13px;color:var(--text-muted);">' + (contact ? mpEsc(contact) + ' &middot; ' : '') + mpEsc(_mp.email) + '</div>' +
        '<div class="mp-pills">' + pills + '</div></div>' +
      '</div>' +
      '<div class="mp-close" onclick="closeMemberProfile()"><i class="ti ti-x"></i></div>' +
    '</div>';
}

function mpRenderTabs() {
  var tabs = document.getElementById('mpTabs');
  if (!tabs) return;
  var baPending = _mp && _mp.business_account && _mp.business_account.status === 'pending';
  var defs = [
    ['overview', 'Overview', ''],
    ['billing', 'Billing', ''],
    ['business', 'Business Account', baPending ? '<span class="mp-tab-dot">1</span>' : ''],
    ['team', 'Team', ''],
    ['activity', 'Activity', '']
  ];
  tabs.innerHTML = defs.map(function (t) {
    return '<div class="mp-tab' + (t[0] === _mpTab ? ' active' : '') + '" onclick="mpTab(\'' + t[0] + '\')">' + t[1] + t[2] + '</div>';
  }).join('');
}

function mpTab(name) { _mpTab = name; mpRenderTabs(); mpRenderBody(); }

function mpRow(k, v) {
  return '<div><span class="mp-k">' + mpEsc(k) + '</span><div>' + (v ? mpEsc(v) : '<span style="color:var(--text-light);">Not provided yet</span>') + '</div></div>';
}

function mpRenderBody() {
  var body = document.getElementById('mpBody');
  if (!body || !_mp) return;
  if (_mpTab === 'overview') body.innerHTML = mpOverview();
  else if (_mpTab === 'billing') body.innerHTML = mpBilling();
  else if (_mpTab === 'business') body.innerHTML = mpBusiness();
  else if (_mpTab === 'team') body.innerHTML = mpTeam();
  else if (_mpTab === 'activity') body.innerHTML = mpActivity();
}

function mpOverview() {
  var app = _mp.application || {};
  var p = _mp.profile || {};
  // Address: prefer the member's in-app profile, else fall back to what they gave
  // on the signup application, so it is not shown as "Not provided yet".
  var appAddress = [app.address_line1, app.address_line2, app.city, app.postcode].filter(Boolean).join(', ');
  var address = p.address || appAddress || '';
  var sector = p.sector || '';
  var regions = Array.isArray(p.regions) ? p.regions.join(', ') : (p.regions || '');
  var turnover = p.turnover || '';
  var jobTitle = app.job_title || p.contact_position || p.contact_job_title || '';
  var phone = app.phone || p.phone || '';
  var companyNo = app.company_number || p.company_number || '';
  return '<p class="mp-sec-label">Company details</p><div class="mp-grid">' +
    mpRow('Company no.', companyNo) +
    mpRow('Sector', sector) +
    '<div style="grid-column:1 / -1;">' + mpRow('Address', address) + '</div>' +
    mpRow('Regions', regions) +
    mpRow('Phone', phone) +
    mpRow('Job title', jobTitle) +
    mpRow('Turnover', turnover) +
    mpRow('Applied', mpDate(app.applied_at)) +
  '</div>' + mpAccount();
}

// Account controls, moved here from the old Users tab. Reuses the functions in
// admin-users.js (resetUserPassword, openMembershipModal, deleteUser), which read
// from ALL_USERS. That list is preloaded at login for owner/manager, and
// mpAccountAction tops it up if needed.
function mpAccount() {
  var email = _mp.email || '';
  if (!email) return '';
  var u = mpFindUser(email);
  var signIn = '';
  if (u) {
    var last = u.last_sign_in_at ? mpDate(u.last_sign_in_at) : 'Never signed in';
    var conf = u.confirmed ? 'confirmed' : 'unconfirmed';
    signIn = '<div style="border:0.5px solid var(--border);border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:13px;">' +
      '<span style="color:var(--text-muted);">Last sign-in</span><div>' + mpEsc(last) + ' &middot; ' + conf + '</div></div>';
  }
  var e = mpEsc(email);
  // When a login exists, offer the normal delete (login-only or permanent). When
  // it does not (e.g. the login was already removed and only data is left), offer
  // a permanent, data-only delete by email so the leftover record can be cleared.
  var deleteBtn = u
    ? '<button class="ba-btn" style="justify-content:center;color:#c53030;border-color:#f0c2c2;" onclick="mpAccountAction(\'delete\',\'' + e + '\',this)"><i class="ti ti-trash" style="font-size:14px;vertical-align:-2px;margin-right:4px;"></i>Delete login</button>'
    : '<button class="ba-btn" style="justify-content:center;color:#c53030;border-color:#f0c2c2;" onclick="mpDeleteData(\'' + e + '\',this)"><i class="ti ti-trash" style="font-size:14px;vertical-align:-2px;margin-right:4px;"></i>Delete member data</button>';
  return '<p class="mp-sec-label" style="margin-top:1.4rem;">Account</p>' + signIn +
    '<div style="display:flex;flex-direction:column;gap:8px;">' +
      '<button class="ba-btn ba-decline" style="justify-content:center;" onclick="mpAccountAction(\'reset\',\'' + e + '\',this)"><i class="ti ti-mail" style="font-size:14px;vertical-align:-2px;margin-right:4px;"></i>Send password reset</button>' +
      '<button class="ba-btn ba-decline" style="justify-content:center;" onclick="mpAccountAction(\'manage\',\'' + e + '\',this)"><i class="ti ti-id-badge-2" style="font-size:14px;vertical-align:-2px;margin-right:4px;"></i>Manage membership</button>' +
      deleteBtn +
    '</div>';
}

// Permanent, data-only delete for a member with no login (the login is already
// gone, so the normal delete buttons have nothing to act on). Clears every record
// for this email: membership, invoices, payments, subscription and the rest.
async function mpDeleteData(email, btn) {
  if (!confirm('Permanently delete ALL data for ' + email + '?\n\nThis member has no login (it was already removed), so only leftover records remain: membership, invoices, payments, subscription and working data. This cannot be undone.')) return;
  var old = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = '...'; }
  try {
    if (typeof usersApi === 'function') {
      await usersApi({ action: 'delete', email: email, mode: 'full' });
    } else {
      var res = await fetch('/.netlify/functions/admin-users', { method: 'POST', headers: adminHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ action: 'delete', email: email, mode: 'full' }) });
      if (!res.ok) { var d = {}; try { d = await res.json(); } catch (x) {} throw new Error(d.error || 'failed'); }
    }
    if (typeof showToast === 'function') showToast(email + ' deleted', 'success');
    closeMemberProfile();
    if (typeof loadMemberships === 'function') loadMemberships();
  } catch (err) {
    if (typeof showToast === 'function') showToast('Error: ' + err.message, 'error'); else alert('Error: ' + err.message);
    if (btn) { btn.disabled = false; btn.textContent = old; }
  }
}

function mpFindUser(email) {
  var list = (typeof ALL_USERS !== 'undefined' && ALL_USERS) ? ALL_USERS : [];
  var want = String(email || '').toLowerCase();
  return list.filter(function (x) { return String(x.email || '').toLowerCase() === want; })[0];
}

async function mpAccountAction(kind, email, btn) {
  if (kind === 'reset') { if (typeof resetUserPassword === 'function') resetUserPassword(email, btn); return; }
  // manage / delete need the auth account from ALL_USERS. Make sure it is loaded.
  var u = mpFindUser(email);
  if (!u && typeof loadUsers === 'function') { try { await loadUsers(); } catch (e) {} u = mpFindUser(email); }
  if (!u) { if (typeof showToast === 'function') showToast('No login found for ' + email + ' yet.', 'error'); else alert('No login found for ' + email + ' yet.'); return; }
  if (kind === 'manage') { if (typeof openMembershipModal === 'function') openMembershipModal(email); return; }
  if (kind === 'delete') {
    var isMember = (u.membership && u.membership.member) ? '1' : '';
    if (typeof deleteUser === 'function') deleteUser(u.id, email, isMember, btn);
  }
}

// Application decision controls (moved off the main board into the profile).
function mpDecision() {
  var app = _mp.application || {};
  var id = app.id;
  if (!id) return '';
  if (app.status === 'pending') {
    var paid = app.payment_status === 'paid';
    var main = paid
      ? '<button class="ba-btn ba-approve" onclick="mbAction(\'' + mpEsc(id) + '\',\'approve\',this)">Approve and invite</button>'
      : '<span style="font-size:12px;color:var(--text-light);">Record the first payment below to enable approval.</span>';
    return '<div style="background:#f7f9fb;border-radius:10px;padding:14px 16px;margin-bottom:1.3rem;">' +
      '<div style="font-weight:600;font-size:13px;margin-bottom:10px;">Application decision</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">' + main +
      '<button class="ba-btn ba-decline" onclick="mbAction(\'' + mpEsc(id) + '\',\'decline\',this)">Decline</button></div></div>';
  }
  if (app.status === 'approved') {
    return '<div style="background:#f7f9fb;border-radius:10px;padding:14px 16px;margin-bottom:1.3rem;">' +
      '<div style="font-weight:600;font-size:13px;margin-bottom:4px;">Invite sent</div>' +
      '<div style="font-size:12px;color:var(--text-secondary);margin-bottom:10px;">The activation link has been emailed. They activate by setting a password.</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;"><button class="ba-btn ba-decline" onclick="mbAction(\'' + mpEsc(id) + '\',\'resend\',this)">Re-send link</button>' +
      '<button class="ba-btn ba-decline" onclick="mbAction(\'' + mpEsc(id) + '\',\'decline\',this)">Decline</button></div></div>';
  }
  return '';
}

function mpBilling() {
  var app = _mp.application || {};
  var invoices = _mp.invoices || [];
  var payments = _mp.payments || [];
  var term = _mp.term;
  var html = mpDecision();
  html += '<p class="mp-sec-label">Membership term</p>';
  html += '<div style="font-size:14px;margin-bottom:1.1rem;">' +
    (term ? (mpDate(term.start) + ' to ' + mpDate(term.end) + ' <span style="color:var(--text-muted);">(' + (term.status === 'expired' ? 'expired' : term.status === 'cancelled' ? 'cancelled' : term.status === 'suspended' ? 'suspended, late payment' : term.days_left + ' days left') + ')</span>') : '<span style="color:var(--text-light);">No active term yet</span>') +
  '</div>';

  html += '<p class="mp-sec-label">Invoices</p>';
  if (!invoices.length) {
    html += '<p style="color:var(--text-light);font-size:13px;margin-bottom:1rem;">No invoice raised yet.</p>';
  } else {
    invoices.forEach(function (iv) {
      var kind = iv.kind === 'renewal' ? ' <span style="color:var(--text-light);font-size:11px;">(renewal)</span>' : '';
      var isMonthly = iv.plan === 'monthly' && !iv.month_no && iv.split_months === 12;
      var planLbl = isMonthly ? ' <span style="color:var(--text-light);font-size:11px;">(annual, paid monthly by card)</span>' : '';
      // Receipt dates are independent of the fixed due-date schedule.
      var excluded = payments.filter(function(p) { return p.invoice_id === iv.id && p.voided_at; });
      var invPays = payments.filter(function (p) { return p.invoice_id === iv.id && !p.voided_at; })
        .sort(function (a, b) { return new Date(a.paid_at || 0) - new Date(b.paid_at || 0); });
      var paid = invPays.reduce(function (t, p) { return t + (p.amount || 0); }, 0);
      var schedule = isMonthly ? mpSchedule(iv, invPays) : [];
      var next = isMonthly ? schedule.find(function(m) { return m.paid < m.amount; }) : null;
      var paidMonths = schedule.filter(function(m) { return m.paid >= m.amount; }).length;
      var nextInst = isMonthly ? (next && next.number) : (iv.status === 'part_paid' ? 2 : 1);

      var statusText = iv.status === 'paid' ? '<span style="color:#166534;">Paid in full</span>'
        : iv.status === 'part_paid' ? '<span style="color:#92400e;">Collecting</span>'
        : '<span style="color:var(--text-muted);">Awaiting card setup</span>';
      var summary = isMonthly
        ? statusText + ' &middot; collected <span style="color:#166534;">' + mpMoney(paid) + '</span> of ' + mpMoney(iv.amount_total) + ' &middot; ' + paidMonths + ' of 12 instalments paid'
        : statusText + ' &middot; paid ' + mpMoney(paid) + ' of ' + mpMoney(iv.amount_total);

      var buttons = '<button class="ba-btn ba-decline" onclick="mbViewInvoice(\'' + mpEsc(iv.id) + '\',\'' + mpEsc(iv.view_token) + '\')">View</button>' +
        (iv.status !== 'paid' ? '<button class="ba-btn ba-decline" onclick="mbEmailInvoice(\'' + mpEsc(iv.id) + '\',this)">Email</button>' +
          (nextInst ? '<button class="ba-btn ba-approve" onclick="mbRecordPayment(\'' + mpEsc(iv.id) + '\',' + nextInst + ',this,\'' + mpEsc(iv.plan || 'half') + '\',' + (next ? next.amount - next.paid : 0) + ')">Record payment</button>' : '') : '');

      var sched = '';
      if (isMonthly) {
        var cols = 'grid-template-columns:22px minmax(90px,1fr) 76px minmax(84px,1fr);gap:6px;';
        sched = '<div style="margin-top:10px;">' +
          '<div style="display:grid;' + cols + 'padding:4px 0;font-size:10px;color:var(--text-muted);border-bottom:0.5px solid var(--border);">' +
            '<div>#</div><div>Scheduled due</div><div style="text-align:right;">Amount</div><div style="text-align:right;">Status / received</div></div>';
        schedule.forEach(function(m) {
          var dateCell = m.due ? mpDate(m.due) : 'Month ' + m.number;
          var statCell = m.paid >= m.amount ? '<span style="color:#166534;">Paid</span>'
            : m.paid ? '<span style="color:#92400e;">Part paid ' + mpMoney(m.paid) + '</span>'
            : '<span style="color:var(--text-muted);">Pending</span>';
          if (m.received) statCell += '<div style="font-size:10px;color:var(--text-muted);">' + mpEsc(m.received) + '</div>';
          sched += '<div style="display:grid;' + cols + 'padding:6px 0;font-size:12px;border-top:0.5px solid var(--border);">' +
            '<div style="color:var(--text-light);">' + m.number + '</div>' +
            '<div>' + dateCell + '</div>' +
            '<div style="text-align:right;">' + mpMoney(m.amount) + '</div>' +
            '<div style="text-align:right;">' + statCell + '</div></div>';
        });
        sched += '</div>';
        if (excluded.length) sched += '<p style="font-size:11px;color:var(--text-muted);margin-top:8px;">' + excluded.length + ' duplicate receipt excluded from totals; original audit records retained.</p>';
      } else {
        sched = invPays.map(function (p) {
          return '<div style="color:var(--text-light);font-size:11px;">Instalment ' + (p.instalment_no || '') + ': ' + mpMoney(p.amount) + ' on ' + mpDate(p.paid_at) + (p.reference ? ' (' + mpEsc(p.reference) + ')' : '') + '</div>';
        }).join('');
      }

      html += '<div style="padding:12px 0;border-top:0.5px solid var(--border);">' +
        '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">' +
          '<div><div style="font-weight:500;">' + mpEsc(iv.invoice_number) + kind + planLbl + '</div>' +
            '<div style="font-size:11px;margin-top:2px;">' + summary + '</div></div>' +
          '<div style="white-space:nowrap;">' + buttons + '</div>' +
        '</div>' + sched +
      '</div>';
    });
  }

  // One primary action depending on state: generate the first invoice, or renew.
  html += '<div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;">';
  var hasOpen = invoices.some(function (iv) { return iv.status !== 'paid'; });
  if (app.id && !invoices.length) {
    html += '<button class="ba-btn ba-approve" onclick="mbGenerateInvoice(\'' + mpEsc(app.id) + '\',this)">Generate invoice</button>';
  } else if (app.id && !hasOpen) {
    html += '<button class="ba-btn ba-decline" onclick="mbRenew(\'' + mpEsc(app.id) + '\',this)">Renew (new invoice)</button>';
  }
  html += '</div>';
  return html;
}

function mpBusiness() {
  var b = _mp.business_account;
  if (!b) {
    return '<p class="mp-sec-label">Business Account</p>' +
      '<p style="font-size:13px;color:var(--text-secondary);">This member has not requested a Business Account. A Business Account lets them charge extra services on account up to an approved limit (max £1,500), invoiced later.</p>';
  }
  var head = '<p class="mp-sec-label">Business Account</p>';
  var details = '<div class="mp-grid" style="margin-bottom:1.2rem;">' +
    mpRow('Requested limit', mpMoney(b.requested_limit)) +
    mpRow('Applied', mpDate(b.applied_at)) +
    mpRow('Authorised contact', b.authorised_name) +
    mpRow('Authorised email', b.authorised_email) +
    mpRow('Terms accepted', b.terms_accepted_at ? ('Yes &middot; ' + mpDate(b.terms_accepted_at)).replace('&middot;', '-') : 'No') +
  '</div>';

  var defLimit = Math.round((b.requested_limit || 150000) / 100);
  var limitInput = '<input id="mpBALimit" type="number" min="0" max="1500" value="' + defLimit + '" style="width:110px;padding:8px 10px;border:1.5px solid var(--border);border-radius:8px;font-size:14px;font-family:inherit;">';

  var decision;
  if (b.status === 'pending') {
    decision = '<div style="background:var(--bg,#f6f8fa);background:#f7f9fb;border-radius:10px;padding:16px;">' +
      '<div style="font-weight:600;font-size:13px;margin-bottom:10px;">Decision</div>' +
      '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px;"><span style="font-size:13px;color:var(--text-secondary);">Approve up to £</span>' + limitInput + '<span style="font-size:11px;color:var(--text-light);">max 1,500</span></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;"><button class="ba-btn ba-approve" onclick="mpBAApprove(this)">Approve account</button>' +
      '<button class="ba-btn ba-decline" onclick="mpBADecline(this)">Decline</button></div></div>';
  } else if (b.status === 'approved') {
    decision = '<div style="background:#f7f9fb;border-radius:10px;padding:16px;">' +
      '<div style="display:flex;justify-content:space-between;font-size:13px;padding:2px 0;"><span style="color:var(--text-secondary);">Status</span><span style="color:#166534;">Approved</span></div>' +
      '<div style="display:flex;justify-content:space-between;font-size:13px;padding:2px 0;"><span style="color:var(--text-secondary);">Spending limit</span><span>' + mpMoney(b.spending_limit) + '</span></div>' +
      '<div style="display:flex;justify-content:space-between;font-size:13px;padding:2px 0 12px;"><span style="color:var(--text-secondary);">On account</span><span>' + mpMoney(b.outstanding || 0) + '</span></div>' +
      '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px;"><span style="font-size:13px;color:var(--text-secondary);">Change limit to £</span>' + limitInput + '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;"><button class="ba-btn ba-decline" onclick="mpBASetLimit(this)">Update limit</button>' +
      '<button class="ba-btn ba-decline" onclick="mpBASuspend(this)">Suspend</button></div></div>';
  } else if (b.status === 'suspended') {
    decision = '<div style="background:#f7f9fb;border-radius:10px;padding:16px;"><div style="font-size:13px;color:var(--text-secondary);margin-bottom:10px;">This account is suspended.</div>' +
      '<button class="ba-btn ba-approve" onclick="mpBAReinstate(this)">Reinstate</button></div>';
  } else {
    decision = '<div style="font-size:13px;color:var(--text-light);">Declined' + (b.decline_reason ? ': ' + mpEsc(b.decline_reason) : '') + '</div>';
  }
  return head + details + decision;
}

function mpTeam() {
  var t = _mp.team;
  if (!t) return '<p class="mp-sec-label">Team</p><p style="font-size:13px;color:var(--text-light);">No company circle / team for this member.</p>';
  var rows = (t.members || []).map(function (m) {
    return '<tr style="border-top:0.5px solid var(--border);"><td style="padding:7px 0;">' + mpEsc(m.email) + '</td><td style="color:var(--text-muted);">' + mpEsc(m.role || '') + '</td><td style="text-align:right;color:var(--text-muted);">' + mpEsc(m.status || '') + '</td></tr>';
  }).join('');
  return '<p class="mp-sec-label">Team</p>' +
    '<div style="font-size:14px;margin-bottom:12px;">' + (t.name ? mpEsc(t.name) + ' &middot; ' : '') + t.seats_used + ' of ' + t.seats_total + ' seats used</div>' +
    (rows ? '<table style="width:100%;border-collapse:collapse;font-size:13px;">' + rows + '</table>' : '');
}

function mpActivity() {
  var a = _mp.activity || {};
  function tile(n, label) { return '<div style="background:var(--bg-light,#f4f6f8);background:#f4f6f8;border-radius:8px;padding:12px;"><div style="font-size:22px;font-weight:600;">' + (n || 0) + '</div><div style="font-size:11px;color:var(--text-muted);">' + label + '</div></div>'; }
  return '<p class="mp-sec-label">Activity</p><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;">' +
    tile(a.tenders, 'Tenders generated') + tile(a.itx, 'ITX jobs') + tile(a.reviews, 'Reviews') + tile(a.vault, 'Vault documents') +
  '</div>';
}

// ---- Business Account actions (reuse admin-business-accounts) --------------
async function mpBAPost(action, extra, btn) {
  var b = _mp && _mp.business_account;
  if (!b) return;
  var oldText = '';
  if (btn) { btn.disabled = true; oldText = btn.textContent; btn.textContent = '...'; }
  try {
    var payload = Object.assign({ id: b.id, action: action }, extra || {});
    var res = await fetch('/.netlify/functions/admin-business-accounts', {
      method: 'POST', headers: adminHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(payload)
    });
    var d = await res.json();
    if (!res.ok) throw new Error((d && d.error) || 'failed');
    if (typeof showToast === 'function') showToast('Business Account ' + action.replace('_', ' ') + 'd.', 'success');
    mpRefresh();
    if (typeof loadMemberships === 'function') loadMemberships();
  } catch (e) {
    if (btn) { btn.disabled = false; if (oldText) btn.textContent = oldText; }
    if (typeof showToast === 'function') showToast('Error: ' + e.message, 'error'); else alert('Error: ' + e.message);
  }
}
function mpReadLimitPence() {
  var el = document.getElementById('mpBALimit');
  var pounds = el ? Math.round(Number(el.value) || 0) : 0;
  if (pounds < 0) pounds = 0; if (pounds > 1500) pounds = 1500;
  return pounds * 100;
}
function mpBAApprove(btn) { mpBAPost('approve', { limit: mpReadLimitPence() }, btn); }
function mpBASetLimit(btn) { mpBAPost('set_limit', { limit: mpReadLimitPence() }, btn); }
function mpBASuspend(btn) { if (confirm('Suspend this Business Account? They will not be able to charge on account.')) mpBAPost('suspend', {}, btn); }
function mpBAReinstate(btn) { mpBAPost('reinstate', {}, btn); }
function mpBADecline(btn) {
  var reason = prompt('Decline this Business Account request. Reason (optional):', '');
  if (reason === null) return;
  mpBAPost('decline', { reason: reason }, btn);
}

