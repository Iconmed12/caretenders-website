
const API = '/.netlify/functions';
let allTenders = [];
let deleteTarget = { id: null };
let currentSection = 'care';
let extractedData = null;
let selectedFile = null;
let nextId = 1;

// ── Admin login (Supabase Auth) ──
// The only way into the admin panel. Sign-in yields a token that the admin
// functions verify server-side against the ADMIN_EMAILS allow-list.
const SB_URL  = 'https://igpjfpncfuawikoyzfcd.supabase.co';
const SB_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlncGpmcG5jZnVhd2lrb3l6ZmNkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA1OTE5NDEsImV4cCI6MjA5NjE2Nzk0MX0.7s3EEk5pJzwJm8jrY4c6XNN2hga2LB1AEWb_vsxNakA';

function adminSb() {
  if (window._adminSbClient) return window._adminSbClient;
  if (!window.supabase) return null;
  // Use a SEPARATE storage key so an admin login is completely independent of
  // the customer site login. Signing into the admin no longer signs you in as a
  // customer (and vice versa), which keeps staff sessions from getting confused.
  window._adminSbClient = window.supabase.createClient(SB_URL, SB_ANON, {
    auth: { storageKey: 'cana-admin-auth', persistSession: true, autoRefreshToken: true }
  });
  // Keep the admin token fresh: supabase-js auto-refreshes the session in the
  // background; mirror the latest access token so admin calls never send a
  // stale one (tokens expire after about an hour).
  window._adminSbClient.auth.onAuthStateChange(function (_event, session) {
    window._adminToken = session ? session.access_token : null;
  });
  return window._adminSbClient;
}

// Adds the admin bearer token to a headers object when signed in via Supabase.
// Every admin function call routes its headers through this so the backend can
// see who is calling (Phase 1a logs it; Phase 1b will enforce it).
function adminHeaders(base) {
  base = base || {};
  if (window._adminToken) base['Authorization'] = 'Bearer ' + window._adminToken;
  return base;
}

// Update fields on a tender via the authenticated patch-tender function (service
// key, admin-gated) instead of writing to the tenders table directly with the
// anon key. This is what lets RLS lock the tenders table to public-read-only.
async function adminPatchTender(id, fields) {
  return fetch(API + '/patch-tender', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ tenderId: id, fields: fields })
  });
}

// Use the signed-in Supabase user's display details for the sidebar only.
// Staff accounts currently store a username; older accounts may only have email.
function rememberAdminProfile(user) {
  user = user || {};
  window._adminEmail = String(user.email || '').toLowerCase();
  var meta = user.user_metadata || {};
  var fullName = [meta.full_name, meta.name, meta.display_name].find(function (v) {
    return typeof v === 'string' && v.trim();
  });
  var accountName = [meta.username, window._adminEmail.split('@')[0]].find(function (v) {
    return typeof v === 'string' && v.trim();
  });
  window._adminDisplayName = fullName ? fullName.trim() : String(accountName || '')
    .replace(/[._-]+/g, ' ').trim().replace(/(^|\s)\p{L}/gu, function (v) { return v.toUpperCase(); });
}

function renderAdminIdentity() {
  var name = window._adminDisplayName || 'Signed-in user';
  var words = name.split(/\s+/).filter(Boolean);
  var initials = words.length > 1
    ? Array.from(words[0])[0] + Array.from(words[words.length - 1])[0]
    : Array.from(words[0] || '').slice(0, 2).join('');
  var roles = { owner: 'Owner', manager: 'Manager', admin: 'Administrator', writer: 'Writer' };
  var nameEl = document.querySelector('.sidebar-user .user-name');
  var avatarEl = document.querySelector('.sidebar-user .user-avatar');
  var roleEl = document.querySelector('.sidebar-user .user-role');
  if (nameEl) {
    nameEl.textContent = name;
    nameEl.title = name;
    nameEl.style.overflow = 'hidden';
    nameEl.style.textOverflow = 'ellipsis';
    nameEl.style.whiteSpace = 'nowrap';
  }
  if (avatarEl) avatarEl.textContent = initials.toUpperCase();
  if (roleEl) roleEl.textContent = roles[window._adminRole] || 'Staff member';
}

function showAdminApp() {
  document.getElementById('loginScreen').style.display = 'none';
  var app = document.getElementById('appScreen');
  // Hold the app hidden until we know the role, so a writer never flashes the
  // full admin before it collapses to just the delivery desk. fetchAdminRole
  // reveals it once the correct view is applied.
  app.classList.add('booting');
  app.style.display = 'block';
  if (typeof loadTenders === 'function') loadTenders();
  fetchAdminRole();
}
function showAdminLogin() {
  document.getElementById('appScreen').style.display = 'none';
  document.getElementById('loginScreen').style.display = 'flex';
}

// Switch the login card between Owner (email + password) and Staff (username + PIN).
function setLoginMode(mode) {
  var owner = document.getElementById('ownerLoginFields');
  var staff = document.getElementById('staffLoginFields');
  var ob = document.getElementById('modeOwnerBtn');
  var sb = document.getElementById('modeStaffBtn');
  var err = document.getElementById('loginError');
  if (err) err.style.display = 'none';
  var isStaff = mode === 'staff';
  if (owner) owner.style.display = isStaff ? 'none' : 'block';
  if (staff) staff.style.display = isStaff ? 'block' : 'none';
  if (ob) { ob.style.background = isStaff ? 'transparent' : '#fff'; ob.style.color = isStaff ? 'var(--text-muted)' : 'var(--text)'; }
  if (sb) { sb.style.background = isStaff ? '#fff' : 'transparent'; sb.style.color = isStaff ? 'var(--text)' : 'var(--text-muted)'; }
}

// Supabase rejects short or weak passwords, so the 6-digit PIN is wrapped into a
// longer deterministic passphrase before it reaches Supabase. Keep this identical
// to pinPassword() in netlify/functions/admin-manage-staff.js.
function pinPassword(username, pin) { return 'Cana-Staff_' + String(username).trim().toLowerCase() + '.' + String(pin) + '_9xK'; }

// Staff / manager sign-in by username + 6-digit PIN. Under the hood this is a
// real Supabase login (username maps to a synthetic email, the PIN is wrapped
// into a passphrase), so it yields the same token everything else already checks.
async function doStaffLogin() {
  var username = ((document.getElementById('staffUsername') || {}).value || '').trim().toLowerCase();
  var pin = (document.getElementById('staffPin') || {}).value || '';
  var errEl = document.getElementById('loginError');
  var sb = adminSb();
  if (!sb) { if (errEl) { errEl.textContent = 'Login service unavailable, please refresh and try again'; errEl.style.display = 'flex'; } return; }
  if (!username || !/^[0-9]{6}$/.test(pin)) {
    if (errEl) { errEl.innerHTML = '<i class="ti ti-alert-circle" style="font-size:15px"></i> Enter your username and 6-digit PIN'; errEl.style.display = 'flex'; }
    return;
  }
  try {
    var email = username + '@staff.getcana.co.uk';
    var r = await sb.auth.signInWithPassword({ email: email, password: pinPassword(username, pin) });
    if (r.error || !r.data || !r.data.session) {
      // Fallback for any login created before the passphrase wrap, which stored
      // the raw PIN as the password.
      var rLegacy = await sb.auth.signInWithPassword({ email: email, password: pin });
      if (!rLegacy.error && rLegacy.data && rLegacy.data.session) { r = rLegacy; }
    }
    if (r.error || !r.data || !r.data.session) {
      if (errEl) { errEl.innerHTML = '<i class="ti ti-alert-circle" style="font-size:15px"></i> Wrong username or PIN'; errEl.style.display = 'flex'; }
      return;
    }
    window._adminToken = r.data.session.access_token;
    rememberAdminProfile(r.data.session.user);
    showAdminApp();
  } catch (e) {
    if (errEl) { errEl.textContent = 'Sign in error: ' + e.message; errEl.style.display = 'flex'; }
  }
}

// Fetch the signed-in person's role, then show/hide sections accordingly.
async function fetchAdminRole() {
  try {
    var res = await fetch('/.netlify/functions/admin-whoami', { headers: adminHeaders() });
    var d = await res.json();
    window._adminRole = (d && d.role) ? d.role : null;
  } catch (e) { window._adminRole = null; }
  renderAdminIdentity();
  applyRoleVisibility();
  var app = document.getElementById('appScreen'); if (app) app.classList.remove('booting');
  refreshSidebarBadges();
}

// Keep the sidebar counts (F.A.T, Delivery) current from any screen so new work
// is noticed without opening those pages. Writers only see the delivery desk.
function refreshSidebarBadges() {
  if (typeof itxRefreshBadge === 'function') itxRefreshBadge();
  if (window._adminRole !== 'writer' && typeof refreshSalesBadge === 'function') refreshSalesBadge();
  if (window._adminRole !== 'writer' && typeof mbRefreshBadge === 'function') mbRefreshBadge();
  if (window._adminRole !== 'writer' && typeof loadTenderRequests === 'function') loadTenderRequests();
  // Preload the Users count on login (owner/manager only, matching who can see
  // the tab) so the badge shows the real number instead of 0 until first click.
  if ((window._adminRole === 'owner' || window._adminRole === 'manager') && typeof loadUsers === 'function') loadUsers();
}

// Owner sees everything. Manager: no Knowledge Base. Admin: no KB, no Staff tab.
function applyRoleVisibility() {
  var role = window._adminRole;
  // Writers only get the ITX board: hide every other nav item and open it.
  if (role === 'writer') {
    document.querySelectorAll('.nav-item').forEach(function (n) { n.style.display = 'none'; });
    var itxNav = document.getElementById('navItx');
    if (itxNav) { itxNav.style.display = ''; if (typeof showPage === 'function') showPage('itx', itxNav); }
    return;
  }
  var isOwner = role === 'owner';
  var isManagerUp = role === 'owner' || role === 'manager';
  var kb = document.getElementById('navKnowledge');
  if (kb) kb.style.display = isOwner ? '' : 'none';
  var staff = document.getElementById('navStaff');
  if (staff) staff.style.display = isManagerUp ? '' : 'none';
  // Users now lives inside Settings as a card, not a top-level nav item.
  var usersCard = document.getElementById('settingsAccountsCard');
  if (usersCard) usersCard.style.display = isManagerUp ? '' : 'none';
  // The account wipe (Danger zone, Settings) is owner-only.
  var danger = document.getElementById('dangerZone');
  if (danger) danger.style.display = isOwner ? '' : 'none';
}

// Owner-only: permanently delete every member account, its data and its files.
// Guarded by a typed phrase here and by requireOwner + the same phrase on the
// server. Shows a plain-English summary of what was removed.
async function wipeAllAccounts() {
  if (!window.confirm('This permanently deletes ALL member accounts, their data and their uploaded files. Your admin and staff logins are kept. This cannot be undone. Continue?')) return;
  var btn = document.getElementById('wipeBtn');
  var out = document.getElementById('wipeResult');
  if (!btn || !out) return;
  btn.disabled = true;
  var old = btn.textContent;
  btn.textContent = 'Wiping...';
  out.style.color = '#64748b';
  out.textContent = 'Deleting logins, data and files. This can take a moment, please wait.';
  try {
    var res = await fetch('/.netlify/functions/admin-wipe-accounts', {
      method: 'POST',
      headers: adminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ confirm: 'DELETE ALL ACCOUNTS' })
    });
    var d = await res.json();
    if (!res.ok) throw new Error((d && d.error) || 'Wipe failed');
    var r = d.report || {};
    out.style.color = (d.ok ? '#1a7a3f' : '#b42318');
    out.innerHTML = 'Done. Logins deleted: ' + (r.logins_deleted || 0) +
      ', kept: ' + (r.logins_kept || 0) + '. Member data cleared: ' + (r.tables_cleared ? 'yes' : 'no') +
      '. Files emptied: ' + ((r.buckets_emptied || []).join(', ') || 'none') + '.' +
      ((r.errors && r.errors.length) ? '<br>Issues to check: ' + r.errors.join('; ') : '');
    var ci = document.getElementById('wipeConfirm');
    if (ci) ci.value = '';
  } catch (e) {
    out.style.color = '#b42318';
    out.textContent = e.message;
  }
  btn.textContent = old;
}

// Show or hide a password field, swapping the eye icon for an eye with a slash.
function togglePw(inputId, btn) {
  var input = document.getElementById(inputId);
  if (!input) return;
  var show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  btn.setAttribute('aria-label', show ? 'Hide' : 'Show');
  btn.innerHTML = show
    ? '<svg viewBox="0 0 24 24"><path d="M9.6 6.2A8.9 8.9 0 0112 6c6 0 9.5 6 9.5 6a15.6 15.6 0 01-3.4 4M6.4 8A15.6 15.6 0 002.5 12s3.5 6 9.5 6a8.9 8.9 0 003-.5"/><path d="M10 10a2.9 2.9 0 004 4"/><path d="M3.5 3.5l17 17"/></svg>'
    : '<svg viewBox="0 0 24 24"><path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.9"/></svg>';
}

async function doLoginSupabase() {
  var email = (document.getElementById('loginEmail') || {}).value || '';
  var pass  = (document.getElementById('loginPass')  || {}).value || '';
  var errEl = document.getElementById('loginError');
  var sb = adminSb();
  if (!sb) {
    if (errEl) { errEl.textContent = 'Login service unavailable, please refresh and try again'; errEl.style.display = 'flex'; }
    return;
  }
  try {
    var r = await sb.auth.signInWithPassword({ email: email.trim(), password: pass });
    if (r.error || !r.data || !r.data.session) {
      if (errEl) { errEl.innerHTML = '<i class="ti ti-alert-circle" style="font-size:15px"></i> ' + ((r.error && r.error.message) || 'Sign in failed'); errEl.style.display = 'flex'; }
      return;
    }
    window._adminToken = r.data.session.access_token;
    rememberAdminProfile(r.data.session.user);
    showAdminApp();
  } catch (e) {
    if (errEl) { errEl.textContent = 'Sign in error: ' + e.message; errEl.style.display = 'flex'; }
  }
}

// On load: reveal the app if a valid Supabase session exists, else fall back to
// the legacy flag, else show the login screen. Restoring the session here also
// re-populates the admin token so calls stay authenticated after a refresh.
async function initAdminAuth() {
  try {
    var sb = adminSb();
    if (sb) {
      var r = await sb.auth.getSession();
      if (r && r.data && r.data.session) {
        window._adminToken = r.data.session.access_token;
        rememberAdminProfile(r.data.session.user);
        return showAdminApp();
      }
    }
  } catch (e) {}
  showAdminLogin();
}
document.addEventListener('DOMContentLoaded', initAdminAuth);

function doLogout() {
  // Show the login screen immediately so logout feels instant. The token revoke
  // is a network call: fire it in the background and do NOT await it (awaiting it
  // was making logout hang for ~10 seconds on a slow connection).
  window._adminToken = null;
  window._adminEmail = '';
  window._adminDisplayName = '';
  window._adminRole = null;
  renderAdminIdentity();
  showAdminLogin();
  try {
    var sb = adminSb();
    if (sb) { var p = sb.auth.signOut(); if (p && p.catch) p.catch(function () {}); }
  } catch (e) {}
}

const CARE_CATS = ['care','domiciliary care','domiciliary','residential','nursing','supported living','supported','mental health','mental','hospital discharge','discharge'];
const COMMERCIAL_CATS = ['commercial','construction','facilities','facilities management','cleaning','consultancy','it & digital','it','digital','logistics','other','it & services','transport','waste','security','employment','business support','marketing','enterprise','training','recruitment'];

// Employment / business-support programmes are never care, whatever category they were
// stamped with on import (their descriptions mention "careers" etc. and used to mis-match).
const BUSINESS_TITLE_RE = /\b(start[ -]?up|business (support|growth|planning)|enterprise skills?|employab\w*|employment (support|programme|services?)|connect to work|careers?|digital marketing|ux|service design|incubat\w*|accelerat\w*)\b/i;

function isCare(t) {
  if (BUSINESS_TITLE_RE.test(t.title||'')) return false;
  const cat = (t.category||'').toLowerCase().trim();
  if (!cat) return !!t.is_non_cqc;
  if (COMMERCIAL_CATS.includes(cat)) return false;
  if (CARE_CATS.includes(cat)) return true;
  if (['construction','facilit','cleaning','consultanc','logistic'].some(k => cat.includes(k))) return false;
  return true;
}

function requiresCqcRating(t) {
  const reqs = (t.eligibility||[]).join(' ').toLowerCase();
  return /cqc\s+registration|registered\s+with\s+(?:the\s+)?cqc|cqc[- ]registered/.test(reqs) || reqs.includes('cqc rating') || reqs.includes('good or outstanding') || reqs.includes('cqc rated') || reqs.includes('cqc inspection') || reqs.includes('rated by cqc');
}

function isNonCqcEligible(t) { return isCare(t) && t.is_non_cqc===true && !!t.why_cqc && !requiresCqcRating(t); }

// Imported tenders awaiting approval (or rejected) belong only on the Tender Import
// page. Expired tenders belong only on the Expired tab. The main tabs (Care,
// Commercial, Non-CQC), dashboard and counts show live listings only, so an
// expired tender drops off those lists automatically the moment it expires.
function isApproved(t) { return t.status !== 'pending_review' && t.status !== 'rejected' && t.status !== 'expired'; }

function autoDetectCategory(text) {
  const t = (text||'').toLowerCase();
  if (/construction|refurb|build|contractor|civil engineer|structural/.test(t)) return 'Construction';
  if (/facilit|estate management|hard fm|soft fm/.test(t)) return 'Facilities';
  if (/clean|janitorial|hygiene service|washroom/.test(t)) return 'Cleaning';
  if (/consult|advisory|professional service|strategy/.test(t)) return 'Consultancy';
  if (/it service|digital|software|cyber|data|technology|ict/.test(t)) return 'IT & Digital';
  if (/logistic|transport|courier|supply chain|delivery/.test(t)) return 'Logistics';
  if (/domiciliary|home care|homecare|personal care/.test(t)) return 'Domiciliary care';
  if (/residential|care home|nursing home/.test(t)) return 'Residential';
  if (/nursing|clinical care|registered nurse/.test(t)) return 'Nursing';
  if (/supported living|supported accommodation/.test(t)) return 'Supported living';
  if (/mental health|psychiatric|wellbeing/.test(t)) return 'Mental health';
  if (/hospital discharge|step.?down|reablement/.test(t)) return 'Hospital discharge';
  return null;
}

function showPage(page, btn) {
  if (page === 'sales' && typeof loadSales === 'function') setTimeout(loadSales,100);
  if (page === 'tenders-import' && typeof loadImportedTenders === 'function') {
    setTimeout(loadImportedTenders, 100);
  }
  if (page === 'requests' && typeof loadTenderRequests === 'function') {
    setTimeout(loadTenderRequests, 100);
  }
  if (page === 'orders' && typeof loadOrders === 'function') {
    setTimeout(loadOrders, 100);
  }
  if (page === 'itx' && typeof loadItx === 'function') {
    setTimeout(loadItx, 100);
  }
  if (page === 'memberships' && typeof loadMemberships === 'function') {
    setTimeout(loadMemberships, 100);
  }
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.getElementById('page-' + page).classList.add('active');
  if (btn) btn.classList.add('active');
  const titles = { dashboard:'Dashboard', care:'Care tenders', commercial:'Commercial tenders', noncqc:'Non-CQC listings', cana:'Cana', knowledge:'Knowledge Base', 'tenders-import':'Tender Import', requests:'F.A.T', orders:'Orders', itx:'ITX Procurement', memberships:'Memberships', sales:'Sales & meetings', staff:'Staff', users:'Users', settings:'Settings' };
  document.getElementById('topbarTitle').textContent = titles[page] || page;
  ['aiUploadBtn','addTenderBtn','aiCommercialBtn','addCommercialBtn','aiNonCqcBtn','addNonCqcBtn'].forEach(function(id) {
    var el = document.getElementById(id); if(el) el.style.display = 'none';
  });
  if (page === 'care') { document.getElementById('aiUploadBtn').style.display='flex'; document.getElementById('addTenderBtn').style.display='flex'; renderCareTable(); }
  if (page === 'commercial') { document.getElementById('aiCommercialBtn').style.display='flex'; document.getElementById('addCommercialBtn').style.display='flex'; renderCommercialTable(); }
  if (page === 'noncqc') { document.getElementById('aiNonCqcBtn').style.display='flex'; document.getElementById('addNonCqcBtn').style.display='flex'; renderNonCqcTable(); }
  if (page === 'expired') { renderExpiredTable(); }
  if (page === 'knowledge') { loadKnowledgeBase(); }
  if (page === 'staff' && typeof loadStaff === 'function') { loadStaff(); }
  if (page === 'users' && typeof loadUsers === 'function') { loadUsers(); }
  if (page === 'cana') { populateCanaTenderSelect(); }
}

function calcTotal(items) { return (items||[]).reduce(function(s,i){ return s+(parseFloat(i.price)||0); },0); }
function fmtDate(d) { if(!d) return ''; try { return new Date(d).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}); } catch(e){ return d; } }
function badgeHtml(s) {
  var map={open:'badge-open',closing:'badge-closing',urgent:'badge-urgent',new:'badge-new',draft:'badge-draft'};
  var lbl={open:'Open',closing:'Closing soon',urgent:'Urgent',new:'New opportunity',draft:'Draft'};
  return '<span class="td-badge '+(map[s]||'badge-draft')+'">'+(lbl[s]||s)+'</span>';
}

function updateCounts() {
  // Counts mirror what the tab tables actually show (approved listings only),
  // so the sidebar badges and dashboard cards always match the tables.
  var expired=allTenders.filter(function(t){return t.status==='expired';});
  var approved=allTenders.filter(isApproved);
  var sbExp = document.getElementById('sbExpired');
  if (sbExp) sbExp.textContent = expired.length;
  var care=approved.filter(isCare);
  var commercial=approved.filter(function(t){return !isCare(t);});
  var nc=approved.filter(function(t){return isNonCqcEligible(t);});
  var CANA_PIPELINE=['live','needs_docs','open'];
  var canaPipeline=allTenders.filter(function(t){return isApproved(t)&&CANA_PIPELINE.indexOf(t.status)!==-1;});
  document.getElementById('sbCare').textContent=care.length;
  document.getElementById('sbCommercial').textContent=commercial.length;
  document.getElementById('sbNonCqc').textContent=nc.length;
  document.getElementById('sbCana').textContent=canaPipeline.length;
  document.getElementById('statTotal').textContent=allTenders.length;
  document.getElementById('statOpen').textContent=approved.filter(function(t){return t.status==='open'||t.status==='live';}).length;
  document.getElementById('statClosing').textContent=approved.filter(function(t){return t.status==='closing'||t.status==='urgent';}).length;
  document.getElementById('statNonCqc').textContent=nc.length;
}

function renderAll() { updateCounts(); renderDashboard(); renderCareTable(); renderCommercialTable(); renderNonCqcTable(); renderExpiredTable(); }

function renderDashboard() {
  var rows=allTenders.filter(isApproved).slice(0,10);
  document.getElementById('dashboardTable').innerHTML=rows.length?rows.map(function(t){return '<tr><td><div class="td-title">'+t.title+'</div><div class="td-org">'+(t.org||'')+'</div></td><td style="font-weight:600">'+(t.value||'')+'</td><td>'+badgeHtml(t.status)+'</td><td style="color:var(--text-muted)">'+fmtDate(t.deadline)+'</td><td><div class="action-btns"><button class="action-btn edit" onclick="openDrawer(\''+t.id+'\',\'care\')" title="Edit"><i class="ti ti-edit"></i></button><button class="action-btn del" onclick="askDelete(\''+t.id+'\')" title="Delete"><i class="ti ti-trash"></i></button></div></td></tr>';}).join(''):'<tr><td colspan="5"><div class="empty-state"><i class="ti ti-file-off"></i>No listings yet</div></td></tr>';
}

function feeStr(t) {
  var p=t.pricing||{};
  if(p.total) return typeof p.total==='number'?'£'+p.total.toLocaleString()+'+VAT':p.total;
  if(Array.isArray(p.items)&&p.items.length){var s=p.items.reduce(function(a,i){return a+(parseFloat(i.price)||0);},0);return s>0?'£'+s.toLocaleString()+'+VAT':'-';}
  return '-';
}

function renderCareTable() {
  var q=(document.getElementById('careSearch').value||'').toLowerCase();
  var rows=allTenders.filter(function(t){return isApproved(t)&&isCare(t)&&(!q||(t.title||'').toLowerCase().includes(q)||(t.org||'').toLowerCase().includes(q));});
  document.getElementById('careCountLabel').textContent='('+rows.length+')';
  var tb=document.getElementById('careTable');
  if(!rows.length){tb.innerHTML='<tr><td colspan="8"><div class="empty-state"><i class="ti ti-file-off"></i>No care tenders yet</div></td></tr>';return;}
  tb.innerHTML=rows.map(function(t){
    var nc=isNonCqcEligible(t);
    var ncBadge=nc?'<span class="td-badge" style="background:#e8f7ee;color:#085041;font-size:10px">Auto</span>':'<span style="color:var(--text-light)">-</span>';
    var publishBtn=t.status==='draft'?'<button class="action-btn" style="background:#e8f7ee;color:#1a7a3f;" onclick="publishDraft(\''+t.id+'\')" title="Publish"><i class="ti ti-send"></i></button>':'';
    return '<tr><td><div class="td-title">'+(t.title||'Untitled')+'</div><div class="td-org">'+(t.org||'')+'</div></td><td>'+(t.organisation||t.org||'')+'</td><td>'+(t.value||'')+'</td><td style="color:var(--green);font-weight:600">'+feeStr(t)+'</td><td>'+ncBadge+'</td><td>'+badgeHtml(t.status)+'</td><td style="color:var(--text-muted);font-size:12px">'+fmtDate(t.deadline)+'</td><td><div class="action-btns">'+publishBtn+'<button class="action-btn edit" onclick="openDrawerById(\''+t.id+'\',\'care\')"><i class="ti ti-edit"></i></button><button class="action-btn del" onclick="askDelete(\''+t.id+'\')"><i class="ti ti-trash"></i></button></div></td></tr>';
  }).join('');
}

function renderCommercialTable() {
  var q=(document.getElementById('commercialSearch').value||'').toLowerCase();
  var rows=allTenders.filter(function(t){return isApproved(t)&&!isCare(t)&&(!q||(t.title||'').toLowerCase().includes(q)||(t.org||'').toLowerCase().includes(q));});
  document.getElementById('commercialCountLabel').textContent='('+rows.length+')';
  var tb=document.getElementById('commercialTable');
  if(!rows.length){tb.innerHTML='<tr><td colspan="7"><div class="empty-state"><i class="ti ti-building-off"></i>No commercial tenders yet</div></td></tr>';return;}
  tb.innerHTML=rows.map(function(t){
    var publishBtn=t.status==='draft'?'<button class="action-btn" style="background:#e8f7ee;color:#1a7a3f;" onclick="publishDraft(\''+t.id+'\')" title="Publish"><i class="ti ti-send"></i></button>':'';
    return '<tr><td><div class="td-title">'+(t.title||'Untitled')+'</div><div class="td-org">'+(t.org||'')+'</div></td><td>'+(t.organisation||t.org||'')+'</td><td>'+(t.value||'')+'</td><td style="color:var(--green);font-weight:600">'+feeStr(t)+'</td><td>'+badgeHtml(t.status)+'</td><td style="color:var(--text-muted);font-size:12px">'+fmtDate(t.deadline)+'</td><td><div class="action-btns">'+publishBtn+'<button class="action-btn edit" onclick="openDrawerById(\''+t.id+'\',\'commercial\')"><i class="ti ti-edit"></i></button><button class="action-btn del" onclick="askDelete(\''+t.id+'\')"><i class="ti ti-trash"></i></button></div></td></tr>';
  }).join('');
}

function renderNonCqcTable() {
  var q=(document.getElementById('nonCqcSearch').value||'').toLowerCase();
  var rows=allTenders.filter(function(t){return isApproved(t)&&(isNonCqcEligible(t))&&(!q||(t.title||'').toLowerCase().includes(q)||(t.org||'').toLowerCase().includes(q));});
  document.getElementById('nonCqcCountLabel').textContent='('+rows.length+')';
  var tb=document.getElementById('nonCqcTable');
  if(!rows.length){tb.innerHTML='<tr><td colspan="7"><div class="empty-state"><i class="ti ti-certificate"></i>No non-CQC listings yet</div></td></tr>';return;}
  tb.innerHTML=rows.map(function(t){
    var isAuto=isNonCqcEligible(t)&&!t.is_non_cqc;
    return '<tr><td><div class="td-title">'+(t.title||'')+'</div><div class="td-org">'+(t.org||'')+'</div></td><td>'+(t.organisation||t.org||'')+'</td><td>'+(t.value||'')+'</td><td style="color:var(--green);font-weight:600">'+feeStr(t)+'</td><td>'+(isAuto?'<span class="td-badge" style="background:#e8f7ee;color:#085041;font-size:10px">Auto</span>':'<span style="color:var(--text-light)">Manual</span>')+'</td><td>'+badgeHtml(t.status)+'</td><td style="color:var(--text-muted);font-size:12px">'+fmtDate(t.deadline)+'</td><td><div class="action-btns"><button class="action-btn edit" onclick="openDrawerById(\''+t.id+'\',\'noncqc\')"><i class="ti ti-edit"></i></button><button class="action-btn del" onclick="askDelete(\''+t.id+'\')"><i class="ti ti-trash"></i></button></div></td></tr>';
  }).join('');
}

// Permanently delete every expired tender. Expired listings are public tenders
// whose deadline has passed; removing them does not touch member or billing data.
// Deletes run server-side (clear-expired) with the service key.
async function clearAllExpired() {
  var expired = allTenders.filter(function(t){ return t.status === 'expired'; });
  if (!expired.length) { if (typeof showToast==='function') showToast('No expired tenders to clear', 'success'); return; }
  if (!confirm('Permanently delete all ' + expired.length + ' expired tenders?\n\nThey are removed from the database and cannot be recovered. The importer will still bring in fresh tenders at its next run.')) return;
  var btn = document.getElementById('clearExpiredBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Deleting...'; }
  try {
    var res = await fetch('/.netlify/functions/clear-expired', { method: 'POST', headers: adminHeaders({ 'Content-Type': 'application/json' }), body: '{}' });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || ('Failed (' + res.status + ')'));
    allTenders = allTenders.filter(function(t){ return t.status !== 'expired'; });
    renderAll();
    if (typeof showToast==='function') showToast('Cleared ' + (data.deleted || expired.length) + ' expired tenders', 'success');
  } catch (e) {
    if (typeof showToast==='function') showToast('Error: ' + e.message, 'error'); else alert('Error: ' + e.message);
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="ti ti-trash" style="font-size:14px;vertical-align:-2px;"></i> Clear all expired'; }
  }
}

function renderExpiredTable() {
  var q = (document.getElementById('expired-search').value||'').toLowerCase();
  var rows = allTenders.filter(function(t){
    return t.status === 'expired' && (!q || (t.title||'').toLowerCase().includes(q) || (t.org||'').toLowerCase().includes(q));
  });
  var tbody = document.getElementById('expired-tbody');
  if (!tbody) return;
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--muted);padding:2rem;">No expired tenders</td></tr>';
    return;
  }
  tbody.innerHTML = rows.map(function(t) {
    return '<tr>' +
      '<td><div class="td-title">' + (t.title||'Untitled') + '</div><div class="td-org">' + (t.org||'') + '</div></td>' +
      '<td>' + (t.organisation||t.org||'') + '</td>' +
      '<td style="color:var(--text-muted);font-size:12px">' + fmtDate(t.deadline) + '</td>' +
      '<td><div class="action-btns">' +
        '<button class="action-btn edit" onclick="openDrawerById(\'' + t.id + '\',\'' + (isCare(t) ? 'care' : 'commercial') + '\')" title="Edit (set a new deadline to relist)"><i class="ti ti-edit"></i></button>' +
        '<button class="action-btn del" onclick="askDelete(\'' + t.id + '\')" title="Delete"><i class="ti ti-trash"></i></button>' +
      '</div></td>' +
    '</tr>';
  }).join('');
}

async function restoreTender(id) {
  // Bring a tender back as a DRAFT so it stays visible on the Care/Commercial tab
  // (editable + publishable). Never use pending_review here: that status only shows
  // on the Tender Import feed, so a non-import tender would vanish from the admin.
  if (!confirm('Bring this tender back as a draft so you can edit and publish it?')) return;
  var res = await adminPatchTender(id, { status: 'draft' });
  if (res.ok) { showToast('Tender brought back as a draft', 'success'); await loadTenders(); renderAll(); }
  else showToast('Could not bring it back', 'error');
}

// AI MODAL
function openAiModal(sectionType) {
  currentSection=sectionType; extractedData=null; selectedFile=null;
  document.getElementById('aiStep1').style.display='block';
  document.getElementById('aiStep2').style.display='none';
  document.getElementById('aiStep3').style.display='none';
  document.getElementById('fileInput').value='';
  document.getElementById('fileSelectedBar').style.display='none';
  document.getElementById('uploadZone').style.display='block';
  document.getElementById('aiAnalyseBtn').style.display='none';
  document.getElementById('aiOpenFormBtn').style.display='none';
  document.getElementById('aiOverlay').classList.add('open');
}
function closeAiModal(){document.getElementById('aiOverlay').classList.remove('open');}
function maybeCloseAi(e){if(e.target===document.getElementById('aiOverlay'))closeAiModal();}
function handleDrag(e){e.preventDefault();document.getElementById('uploadZone').classList.add('dragover');}
function handleDragLeave(){document.getElementById('uploadZone').classList.remove('dragover');}
function handleDrop(e){e.preventDefault();document.getElementById('uploadZone').classList.remove('dragover');var f=e.dataTransfer.files[0];if(f)setFile(f);}
function handleFileSelect(e){var f=e.target.files[0];if(f)setFile(f);}
function setFile(file){
  selectedFile=file;
  document.getElementById('selectedFileName').textContent=file.name;
  document.getElementById('selectedFileSize').textContent=(file.size/1024).toFixed(1)+' KB · Ready to analyse';
  document.getElementById('fileSelectedBar').style.display='flex';
  document.getElementById('uploadZone').style.display='none';
  document.getElementById('aiAnalyseBtn').style.display='flex';
}
function clearFile(){
  selectedFile=null;document.getElementById('fileInput').value='';
  document.getElementById('fileSelectedBar').style.display='none';
  document.getElementById('uploadZone').style.display='block';
  document.getElementById('aiAnalyseBtn').style.display='none';
}

async function runAiExtraction() {
  if(!selectedFile) return;
  document.getElementById('aiStep1').style.display='none';
  document.getElementById('aiStep2').style.display='block';
  document.getElementById('aiAnalyseBtn').style.display='none';
  var steps=['ps1','ps2','ps3','ps4'];
  for(var i=0;i<steps.length;i++){
    await delay(700);
    if(i>0) document.getElementById(steps[i-1]).className='proc-step done';
    document.getElementById(steps[i]).className='proc-step active';
  }
  try {
    var isPdf=selectedFile.type==='application/pdf'||selectedFile.name.toLowerCase().endsWith('.pdf');
    var payload;
    if(isPdf){
      var base64=await readFileAsBase64(selectedFile);
      payload={base64:base64,mimetype:'application/pdf',filename:selectedFile.name};
    } else {
      var text=await readFileAsText(selectedFile);
      payload={text:text,filename:selectedFile.name};
    }
    var res=await fetch(API+'/extract-tender',{method:'POST',headers:adminHeaders({'Content-Type':'application/json'}),body:JSON.stringify(payload)});
    var rawText=await res.text();
    if(!rawText||rawText.trim()==='') throw new Error('Empty response from server (status '+res.status+')');
    var data;
    try{data=JSON.parse(rawText);}catch(e){throw new Error('Bad response: '+rawText.substring(0,200));}
    if(!res.ok||data.error) throw new Error(data.error||'Server error '+res.status);
    extractedData=data;
    document.getElementById('ps4').className='proc-step done';
    await delay(400);
    document.getElementById('aiStep2').style.display='none';
    document.getElementById('aiStep3').style.display='block';
    renderPreview(data);
    document.getElementById('aiOpenFormBtn').style.display='flex';
  } catch(err) {
    document.getElementById('aiStep2').style.display='none';
    document.getElementById('aiStep1').style.display='block';
    document.getElementById('fileSelectedBar').style.display='flex';
    document.getElementById('uploadZone').style.display='none';
    document.getElementById('aiAnalyseBtn').style.display='flex';
    showToast('Extraction failed: '+err.message,'error');
  }
}

function readFileAsBase64(file){
  return new Promise(function(res,rej){
    var reader=new FileReader();
    reader.onload=function(e){res(e.target.result.split(',')[1]);};
    reader.onerror=rej;
    reader.readAsDataURL(file);
  });
}
function readFileAsText(file){
  return new Promise(function(res,rej){
    var reader=new FileReader();
    reader.onload=function(e){res(e.target.result);};
    reader.onerror=rej;
    reader.readAsText(file);
  });
}

function renderPreview(data) {
  var ch='<span class="conf conf-high"><i class="ti ti-check" style="font-size:10px"></i> Extracted</span>';
  var fields=[
    {l:'Tender title',v:data.title||'Not found'},
    {l:'Organisation',v:data.org||'Not found'},
    {l:'Region',v:data.region||'Not found'},
    {l:'Contract value',v:data.value||'Not found'},
    {l:'Duration',v:data.duration||'Not found'},
    {l:'Deadline',v:data.deadline||'Not found'},
    {l:'Our price (from doc)',v:data.our_price||'Not stated'},
    {l:'Description',v:data.description||'Not found',multi:true},
    {l:'Eligibility',v:(data.eligibility||[]).join('\n'),multi:true},
  ];
  document.getElementById('previewFields').innerHTML=fields.map(function(f){return '<div class="pf"><div class="pf-label"><span class="ai-tag">AI</span>'+f.l+ch+'</div><div class="pf-value'+(f.multi?' multi':'')+'">'+(f.v||'')+'</div></div>';}).join('');
}

function openInForm(){closeAiModal();openDrawer(null,currentSection,extractedData);}
function delay(ms){return new Promise(function(r){setTimeout(r,ms);});}

function openDrawerById(id,section){
  var t=allTenders.find(function(x){return x.id===id;});
  if(t) openDrawer(t,section);
}

function openDrawer(tOrId,sectionType,aiData){
  currentSection=sectionType||'care';
  var isNc=sectionType==='noncqc';
  var isCommercial=sectionType==='commercial';
  document.getElementById('editIsNonCqc').value=isNc?'1':'0';
  document.getElementById('categoryRow').style.display=isNc?'none':'grid';
  document.getElementById('whyCqcRow').style.display=isNc?'flex':'none';
  document.getElementById('aiBadge').style.display=aiData?'inline-flex':'none';
  ['Title','Org','Region','Value','Duration','Deadline','Desc','Link'].forEach(function(f){
    var el=document.getElementById('f'+f);if(el)el.classList.remove('ai-filled');
    var hint=document.getElementById('hint'+f);if(hint)hint.style.display='none';
  });
  var t=null;
  if(tOrId&&typeof tOrId==='object') t=tOrId;
  else if(tOrId&&typeof tOrId==='string') t=allTenders.find(function(x){return x.id===tOrId;});
  if(t){
    document.getElementById('editId').value=t.id||'';
    document.getElementById('drawerTitleText').childNodes[0].textContent='Edit tender ';
    document.getElementById('saveLabel').textContent='Save changes';
    document.getElementById('fTitle').value=t.title||'';
    document.getElementById('fOrg').value=t.org||t.organisation||'';
    document.getElementById('fRegion').value=t.region||'';
    document.getElementById('fValue').value=t.value||'';
    document.getElementById('fDuration').value=t.duration||'';
    document.getElementById('fDeadline').value=t.deadline||'';
    document.getElementById('fStatus').value=t.status||'open';
    document.getElementById('fDesc').value=t.description||'';
    document.getElementById('fLink').value=t.link||t.submission_link||'';
    document.getElementById('fCategory').value=t.category||(isCommercial?'Construction':'Domiciliary care');
    if(isNc) document.getElementById('fWhyCqc').value=t.why_cqc||'';
    buildEligRows(Array.isArray(t.eligibility)?t.eligibility:[]);
    setLots(t.lots);
  } else if(aiData){
    document.getElementById('editId').value='';
    document.getElementById('drawerTitleText').childNodes[0].textContent='Review AI-extracted tender ';
    document.getElementById('saveLabel').textContent='Add tender';
    [['fTitle',aiData.title,'hintTitle'],['fOrg',aiData.org,'hintOrg'],['fRegion',aiData.region,'hintRegion'],
     ['fValue',aiData.value,'hintValue'],['fDuration',aiData.duration,'hintDuration'],
     ['fDeadline',aiData.deadline,'hintDeadline'],['fDesc',aiData.description,'hintDesc'],['fLink',aiData.link,'hintLink']
    ].forEach(function(arr){
      var el=document.getElementById(arr[0]);el.value=arr[1]||'';
      if(arr[1]){el.classList.add('ai-filled');var h=document.getElementById(arr[2]);if(h)h.style.display='flex';}
    });
    document.getElementById('fStatus').value='open';
    if(!isNc){
      var aiCat=aiData.category||autoDetectCategory((aiData.title||'')+' '+(aiData.description||''))||(isCommercial?'Construction':'Domiciliary care');
      document.getElementById('fCategory').value=aiCat;
    }
    buildEligRows(aiData.eligibility&&aiData.eligibility.length?aiData.eligibility:['']);
    setLots([]);
  } else {
    document.getElementById('editId').value='';
    document.getElementById('drawerTitleText').childNodes[0].textContent='Add '+(isNc?'listing ':isCommercial?'commercial tender ':'care tender ');
    document.getElementById('saveLabel').textContent=isNc?'Add listing':'Add tender';
    ['fTitle','fOrg','fRegion','fValue','fDuration','fDesc','fWhyCqc','fLink'].forEach(function(f){
      var el=document.getElementById(f);if(el){el.value='';el.classList.remove('ai-filled');}
    });
    document.getElementById('fDeadline').value='';
    document.getElementById('fStatus').value='open';
    if(!isNc) document.getElementById('fCategory').value=isCommercial?'Construction':'Domiciliary care';
    buildEligRows(['']);
    setLots([]);
    // Restore an unsaved draft for this section so nothing is lost on a close.
    var _draft=getLocalDraft(); if(_draft) restoreLocalDraft(_draft);
  }
  document.getElementById('drawerOverlay').classList.add('open');
}

function closeDrawer(){document.getElementById('drawerOverlay').classList.remove('open');}
// Click-outside no longer closes the drawer (it lost people's work). Kept as a
// no-op so any old reference is harmless.
function maybeCloseDrawer(e){}
// Cancel = deliberately discard the draft; the X just closes and keeps it.
function cancelDrawer(){clearLocalDraft();closeDrawer();}

// ── Auto draft save (local, per section) so work is never lost on close ──
var DRAFT_KEY='cana_tender_draft';
function _dv(id){var e=document.getElementById(id);return e?e.value:'';}
function saveLocalDraft(){
  if(document.getElementById('editId').value) return; // only for new tenders
  try{
    var d={section:currentSection,isNc:_dv('editIsNonCqc'),
      fTitle:_dv('fTitle'),fOrg:_dv('fOrg'),fRegion:_dv('fRegion'),fValue:_dv('fValue'),
      fDuration:_dv('fDuration'),fDeadline:_dv('fDeadline'),fStatus:_dv('fStatus'),
      fCategory:_dv('fCategory'),fLink:_dv('fLink'),fDesc:_dv('fDesc'),fWhyCqc:_dv('fWhyCqc'),
      eligibility:(typeof getEligItems==='function'?getEligItems():[])};
    if(d.fTitle||d.fOrg||d.fDesc||d.fValue) localStorage.setItem(DRAFT_KEY,JSON.stringify(d));
  }catch(e){}
}
function getLocalDraft(){
  try{var d=JSON.parse(localStorage.getItem(DRAFT_KEY)||'null');
    return (d&&d.section===currentSection&&(d.fTitle||d.fOrg||d.fDesc||d.fValue))?d:null;}catch(e){return null;}
}
function restoreLocalDraft(d){
  ['fTitle','fOrg','fRegion','fValue','fDuration','fDeadline','fStatus','fCategory','fLink','fDesc','fWhyCqc'].forEach(function(id){
    var e=document.getElementById(id); if(e&&d[id]!=null&&d[id]!=='') e.value=d[id];
  });
  if(Array.isArray(d.eligibility)&&d.eligibility.length) buildEligRows(d.eligibility);
}
function clearLocalDraft(){try{localStorage.removeItem(DRAFT_KEY);}catch(e){}}
document.addEventListener('DOMContentLoaded',function(){
  var body=document.querySelector('.drawer-body');
  if(!body) return;
  var t; body.addEventListener('input',function(){clearTimeout(t);t=setTimeout(saveLocalDraft,400);});
});

// ── Lots (multi-lot tenders) ──
function toggleLots(){
  var on=document.getElementById('fHasLots').checked;
  document.getElementById('lotsWrap').style.display=on?'block':'none';
  if(on && !document.getElementById('lotsList').children.length) addLotRow();
}
function addLotRow(name,ref){
  var list=document.getElementById('lotsList'); if(!list) return;
  var row=document.createElement('div');
  row.className='lot-row';
  row.style.cssText='display:grid;grid-template-columns:1fr 150px 32px;gap:8px;align-items:center;';
  var n=document.createElement('input'); n.type='text'; n.placeholder='Lot name e.g. Central 1 - Welwyn Hatfield'; n.value=name||''; n.className='form-input';
  var r=document.createElement('input'); r.type='text'; r.placeholder='Reference'; r.value=ref||''; r.className='form-input';
  var x=document.createElement('button'); x.type='button'; x.innerHTML='<i class="ti ti-x"></i>'; x.style.cssText='background:none;border:none;color:#dc2626;cursor:pointer;font-size:16px;'; x.onclick=function(){row.remove();};
  row.appendChild(n); row.appendChild(r); row.appendChild(x);
  list.appendChild(row);
}
function buildLotRows(items){
  var list=document.getElementById('lotsList'); if(!list) return; list.innerHTML='';
  (items||[]).forEach(function(l){ addLotRow(l.name||l.title||'', l.ref||l.reference||''); });
}
function getLots(){
  var list=document.getElementById('lotsList'); if(!list) return [];
  return Array.from(list.querySelectorAll('.lot-row')).map(function(row){
    var ins=row.querySelectorAll('input'); return {name:ins[0].value.trim(), ref:ins[1].value.trim()};
  }).filter(function(l){return l.name;});
}
function setLots(items){
  var cb=document.getElementById('fHasLots'); if(!cb) return;
  var has=Array.isArray(items)&&items.length>0;
  cb.checked=has;
  document.getElementById('lotsWrap').style.display=has?'block':'none';
  buildLotRows(has?items:[]);
}

var prc=0;
function buildPriceRows(items){prc=0;document.getElementById('pricingBuilder').innerHTML='';items.forEach(function(i){_addPR(i.label,i.price);});updatePriceTotal();}
function _addPR(label,price){
  var b=document.getElementById('pricingBuilder');
  var d=document.createElement('div');d.className='price-row';d.id='pr'+prc;
    // Build price row using DOM to avoid quote escaping issues
  var inp1=document.createElement('input');inp1.type='text';inp1.placeholder='e.g. Bid writing';inp1.value=label||'';inp1.oninput=updatePriceTotal;
  var inp2=document.createElement('input');inp2.type='number';inp2.placeholder='Amount';inp2.value=price||'';inp2.oninput=updatePriceTotal;
  var btn=document.createElement('button');btn.className='rm-price';btn.type='button';
  btn.innerHTML='<i class="ti ti-x"></i>';
  var n=prc;btn.onclick=function(){document.getElementById('pr'+n).remove();updatePriceTotal();};
  d.appendChild(inp1);d.appendChild(inp2);d.appendChild(btn);
  b.appendChild(d);prc++;
}
function addPriceRow(){_addPR('','');updatePriceTotal();}
function updatePriceTotal(){var t=Array.from(document.querySelectorAll('#pricingBuilder input[type=number]')).reduce(function(s,i){return s+(parseFloat(i.value)||0);},0);document.getElementById('priceTotalPreview').textContent=t>0?'£'+t.toLocaleString()+'+VAT':'£0';}
function getPriceItems(){return Array.from(document.querySelectorAll('#pricingBuilder .price-row')).map(function(r){var ins=r.querySelectorAll('input');return{label:ins[0].value,price:ins[1].value};}).filter(function(i){return i.label||i.price;});}

var ec=0;
function buildEligRows(items){ec=0;document.getElementById('eligList').innerHTML='';items.forEach(function(v){addEligRow(v);});}
function addEligRow(val){
  val=val||'';
  var list=document.getElementById('eligList');
  var d=document.createElement('div');d.className='elig-item';d.id='el'+ec;
  var inp=document.createElement('input');inp.type='text';inp.placeholder='e.g. CQC registration required';inp.value=val;
  var btn=document.createElement('button');btn.className='rm-elig';btn.innerHTML='<i class="ti ti-x"></i>';
  btn.onclick=function(){d.remove();};
  d.appendChild(inp);d.appendChild(btn);
  list.appendChild(d);ec++;
}
function getEligItems(){return Array.from(document.querySelectorAll('#eligList input')).map(function(i){return i.value;}).filter(function(v){return v.trim();});}

function tryAutoCategory(){ /* Preserve the administrator's selected category. */ }

async function saveTender(draft){
  draft=draft||false;
  var isNonCqc=document.getElementById('editIsNonCqc').value==='1';
  var id=document.getElementById('editId').value;
  var deadline=document.getElementById('fDeadline').value;
  var cat=document.getElementById('fCategory').value||null;
  var previous=allTenders.find(t=>t.id===id);
  var nonCqcReason=isNonCqc?document.getElementById('fWhyCqc').value.trim():(previous?.is_non_cqc?previous.why_cqc||'':'');
  var commercialCats=['Construction','Facilities','Cleaning','Consultancy','IT & Digital','Logistics','Other'];
  var tender={
    id:id||(isNonCqc?'NC':'T')+'-2026-'+String(nextId++).padStart(3,'0'),
    // New manual tenders do NOT go live on publish; they sit in the dashboard as
    // "needs documents" until the docs are uploaded and it is set live. Editing
    // an existing tender still respects the chosen status.
    status:draft?'draft':(id?(document.getElementById('fStatus').value||'needs_docs'):'needs_docs'),
    title:document.getElementById('fTitle').value,
    org:document.getElementById('fOrg').value,
    region:document.getElementById('fRegion').value,
    value:document.getElementById('fValue').value,
    duration:document.getElementById('fDuration').value,
    deadline:previous?.tender_stages!=null?previous.deadline:(deadline||null),
    days_left:deadline?Math.max(0,Math.round((new Date(deadline)-new Date())/(1000*60*60*24))):0,
    link:document.getElementById('fLink').value,
    description:document.getElementById('fDesc').value,
    eligibility:getEligItems(),
    is_non_cqc:!commercialCats.includes(cat) && !!nonCqcReason && !requiresCqcRating({eligibility:getEligItems()}),
    why_cqc:nonCqcReason||null,
    category:cat,
  };
  // Only include lots when multi-lot is enabled, so normal tenders never send
  // the field (and never need the column). Requires the `lots` jsonb column.
  var _hasLots=document.getElementById('fHasLots'); tender.lots=_hasLots&&_hasLots.checked?getLots():[];
  document.getElementById('savingSpinner').style.display='block';
  document.getElementById('saveIcon').style.display='none';
  document.getElementById('publishBtn').disabled=true;
  try {
    var res=await fetch(API+'/save-tender',{method:'POST',headers:adminHeaders({'Content-Type':'application/json'}),body:JSON.stringify({action:'upsert',tender:tender})});
    var data=await res.json();
    if(data.error) throw new Error(data.error);
    var idx=allTenders.findIndex(function(x){return x.id===tender.id;});
    if(idx>-1) allTenders[idx]=Object.assign({},allTenders[idx],tender); else allTenders.unshift(tender);
    clearLocalDraft();
    closeDrawer();renderAll();
    showToast(draft?'Draft saved':(id?'Tender updated':'Tender added, upload its documents in the dashboard before it goes live'),'success');
  } catch(err){
    showToast('Save failed: '+err.message,'error');
  } finally {
    document.getElementById('savingSpinner').style.display='none';
    document.getElementById('saveIcon').style.display='inline';
    document.getElementById('publishBtn').disabled=false;
  }
}
function saveDraft(){saveTender(true);}

async function publishDraft(id){
  var t=allTenders.find(function(x){return x.id===id;});
  if(!t) return;
  t.status='open';
  try {
    var res=await fetch(API+'/save-tender',{method:'POST',headers:adminHeaders({'Content-Type':'application/json'}),body:JSON.stringify({action:'upsert',tender:t})});
    var data=await res.json();
    if(!res.ok||data.error) throw new Error(data.error);
    showToast('Tender published to live site','success');
    await loadTenders();
  } catch(e){showToast('Publish failed: '+e.message,'error');}
}

function askDelete(id){deleteTarget={id:id};document.getElementById('confirmOverlay').classList.add('open');}
async function confirmDelete(){
  var id=deleteTarget.id;
  document.getElementById('confirmOverlay').classList.remove('open');
  try {
    var res=await fetch(API+'/save-tender',{method:'POST',headers:adminHeaders({'Content-Type':'application/json'}),body:JSON.stringify({action:'delete',tender:{id:id}})});
    var data=await res.json();
    if(data.error) throw new Error(data.error);
    allTenders=allTenders.filter(function(x){return x.id!==id;});
    renderAll();showToast('Listing deleted','error');
  } catch(err){showToast('Delete failed: '+err.message,'error');}
}

var canaDocData={quality:[],spec:[],scoring:[]};
