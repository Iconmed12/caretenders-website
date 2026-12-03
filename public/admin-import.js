// ── Tender Import globals ──
var tiAllTenders = [];
var tiCurrentFilter = 'all';
var SUPABASE_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';
var SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlncGpmcG5jZnVhd2lrb3l6ZmNkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA1OTE5NDEsImV4cCI6MjA5NjE2Nzk0MX0.7s3EEk5pJzwJm8jrY4c6XNN2hga2LB1AEWb_vsxNakA';

async function sbFetch(path, opts) {
  var res = await fetch(SUPABASE_URL + path, Object.assign({
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY, 'Content-Type': 'application/json' }
  }, opts || {}));
  return res;
}

// ── Fine subcategory classification (client-side, from title + description) ──
// Broad category stays care/commercial in the data; this is display-only for the breakdown.
var TI_SUBCATS = [
  { key:'care',        label:'Care',         icon:'ti-heart',             color:'#1D9E75', kws:['care','social care','domiciliary','residential','nursing','supported living','mental health','learning disabilit','older people','cqc','personal care','home care','homecare','extra care','respite','reablement','care home','foster'] },
  { key:'cleaning',    label:'Cleaning',     icon:'ti-spray',             color:'#0F6E56', kws:['cleaning','janitorial','custodial'] },
  { key:'construction',label:'Construction', icon:'ti-tools',             color:'#BA7517', kws:['construction','building works','refurbishment','new build','demolition','civil engineering'] },
  { key:'facilities',  label:'Facilities',   icon:'ti-building-warehouse', color:'#534AB7', kws:['facilities','facilities management','grounds','caretaking','building maintenance','maintenance','fm '] },
  { key:'it',          label:'IT & digital', icon:'ti-device-laptop',     color:'#185FA5', kws:['software','digital','technology','ict','cyber','cloud','infrastructure','data '] },
  { key:'transport',   label:'Transport',    icon:'ti-truck',             color:'#993C1D', kws:['transport','fleet','logistics','waste','recycling','passenger transport'] },
  { key:'security',    label:'Security',     icon:'ti-shield',            color:'#A32D2D', kws:['security','guarding','cctv'] },
  { key:'professional',label:'Professional', icon:'ti-briefcase',         color:'#888780', kws:['consultancy','advisory','professional services','training','recruitment','workforce','staffing'] },
  { key:'other',       label:'Other',        icon:'ti-dots',              color:'#888780', kws:[] }
];

function tiSubcat(t) {
  // Respect the real category first: a commercial tender must never show as Care
  // just because its description mentions "residential" etc.
  if (t.category === 'care') return 'care';
  var text = ((t.title||'') + ' ' + (t.description||t.org||'')).toLowerCase();
  for (var i = 0; i < TI_SUBCATS.length; i++) {
    var s = TI_SUBCATS[i];
    if (s.key === 'care') continue; // never label a non-care tender as Care
    if (s.kws.length && s.kws.some(function(kw){ return text.indexOf(kw) !== -1; })) return s.key;
  }
  return 'professional';
}

function tiRenderBreakdown() {
  var host = document.getElementById('ti-cat-boxes');
  if (!host) return;
  var now = Date.now();
  var fourWeeks = now + (28 * 24 * 60 * 60 * 1000);
  var counts = {};
  TI_SUBCATS.forEach(function(s){ counts[s.key] = { live: 0, pending: 0, expiring: 0 }; });
  tiAllTenders.forEach(function(t){
    var k = tiSubcat(t);
    if (!counts[k]) counts[k] = { live: 0, pending: 0, expiring: 0 };
    if (t.status === 'rejected' || t.status === 'expired') return;
    if (t.status === 'pending_review') counts[k].pending++;
    else counts[k].live++;
    if (t.deadline) {
      var dl = new Date(t.deadline).getTime();
      if (!isNaN(dl) && dl >= now && dl <= fourWeeks) counts[k].expiring++;
    }
  });
  var rows = TI_SUBCATS.filter(function(s){ return counts[s.key].live > 0 || counts[s.key].pending > 0; });
  if (!rows.length) { host.innerHTML = ''; return; }
  var cell = 'padding:9px 14px;font-size:0.82rem;border-bottom:1px solid var(--border);';
  var head = 'padding:9px 14px;font-size:0.68rem;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.03em;border-bottom:1px solid var(--border);text-align:left;';
  host.innerHTML =
    '<div style="background:#fff;border:1px solid var(--border);border-radius:10px;overflow:hidden;">' +
    '<table style="width:100%;border-collapse:collapse;">' +
      '<thead><tr>' +
        '<th style="' + head + '">Category</th>' +
        '<th style="' + head + '">Live</th>' +
        '<th style="' + head + '">Pending</th>' +
        '<th style="' + head + '">Expiring in 4 weeks</th>' +
      '</tr></thead><tbody>' +
      rows.map(function(s){
        var c = counts[s.key];
        var active = window._tiSubFilter === s.key;
        var expCell = c.expiring > 0
          ? '<span style="color:#dc2626;font-weight:700;">' + c.expiring + '</span>'
          : '<span style="color:var(--text-light);">0</span>';
        return '<tr onclick="tiFilterBySub(\'' + s.key + '\')" style="cursor:pointer;background:' + (active?'#eef6ff':'transparent') + ';">' +
          '<td style="' + cell + '"><i class="ti ' + s.icon + '" style="font-size:14px;color:' + s.color + ';vertical-align:-2px;"></i> ' + s.label + '</td>' +
          '<td style="' + cell + 'color:#166534;font-weight:600;">' + c.live + '</td>' +
          '<td style="' + cell + 'font-weight:600;">' + c.pending + '</td>' +
          '<td style="' + cell + '">' + expCell + '</td>' +
        '</tr>';
      }).join('') +
    '</tbody></table></div>';
}

function tiFilterBySub(key) {
  window._tiSubFilter = (window._tiSubFilter === key) ? '' : key;
  var dd = document.getElementById('ti-cat-dropdown');
  if (dd) dd.value = window._tiSubFilter || '';
  tiRenderBreakdown();
  tiRender();
}

function tiCatDropdownChange(key) {
  window._tiSubFilter = key || '';
  tiRenderBreakdown();
  tiRender();
}

function tiPopulateCatDropdown() {
  var dd = document.getElementById('ti-cat-dropdown');
  if (!dd) return;
  var current = dd.value;
  dd.innerHTML = '<option value="">All categories</option>' +
    TI_SUBCATS.map(function(s){ return '<option value="' + s.key + '">' + s.label + '</option>'; }).join('');
  dd.value = window._tiSubFilter || current || '';
}


async function loadImportedTenders() {
  try {
    var res = await fetch('/.netlify/functions/get-import-tenders', { headers: adminHeaders() });
    var data = await res.json();
    tiAllTenders = Array.isArray(data) ? data : [];
    tiUpdateStats();
    tiRender();
    // Update nav badge
    var pending = tiAllTenders.filter(function(t){ return t.status === 'pending_review'; }).length;
    var badge = document.getElementById('sbImport');
    if (badge) badge.textContent = pending || 0;
  } catch(e) { console.log('loadImportedTenders error:', e.message); }
}

function tiUpdateStats() {
  var pending  = tiAllTenders.filter(function(t){ return t.status === 'pending_review'; }).length;
  var live     = tiAllTenders.filter(function(t){ return t.status === 'live' || t.status === 'needs_docs'; }).length;
  var rejected = tiAllTenders.filter(function(t){ return t.status === 'rejected'; }).length;
  var setEl = function(id, val) { var el = document.getElementById(id); if(el) el.textContent = val; };
  setEl('ti-count-pending',  pending);
  setEl('ti-count-live',     live);
  setEl('ti-count-rejected', rejected);
  setEl('ti-count-total',    tiAllTenders.length);
  tiRenderBreakdown();
  tiPopulateYears();
  tiPopulateCatDropdown();
}

function tiPopulateYears() {
  var sel = document.getElementById('ti-year-filter');
  if (!sel) return;
  var years = {};
  tiAllTenders.forEach(function(t){
    if (t.deadline) { var y = new Date(t.deadline).getFullYear(); if (!isNaN(y)) years[y] = true; }
  });
  var sorted = Object.keys(years).sort();
  var current = sel.value;
  sel.innerHTML = '<option value="">All years</option>' + sorted.map(function(y){ return '<option value="' + y + '">' + y + '</option>'; }).join('');
  if (current) sel.value = current;
}

function tiSetFilter(filter) {
  tiCurrentFilter = filter;
  // The All tab means literally everything: clear category, year and search too
  if (filter === 'all') {
    window._tiSubFilter = '';
    var cd = document.getElementById('ti-cat-dropdown'); if (cd) cd.value = '';
    var yr = document.getElementById('ti-year-filter'); if (yr) yr.value = '';
    var sr = document.getElementById('ti-search'); if (sr) sr.value = '';
    tiRenderBreakdown();
  }
  document.querySelectorAll('.ti-tab').forEach(function(b){ b.classList.remove('active'); });
  var tab = document.getElementById('ti-tab-' + (filter === 'pending_review' ? 'pending' : filter));
  if (tab) tab.classList.add('active');
  var clearBtn = document.getElementById('ti-clear-rejected');
  if (clearBtn) clearBtn.style.display = (filter === 'rejected') ? 'inline-block' : 'none';
  tiRender();
}

// ── Claim / lock helpers ──
// A claim stops a second staff member working the same pending tender. It auto
// expires after 15 minutes so nothing ever gets stuck if someone forgets to
// release it. Identity is the logged-in admin email (window._adminEmail).
var TI_LOCK_TTL_MS = 15 * 60 * 1000;
function tiEsc(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function tiLockActive(t) { return !!(t.locked_by && t.locked_at && (Date.now() - new Date(t.locked_at).getTime()) < TI_LOCK_TTL_MS); }
function tiLockedByMe(t) { return tiLockActive(t) && String(t.locked_by).toLowerCase() === String(window._adminEmail || '').toLowerCase(); }
function tiLockName(email) { var n = String(email || '').split('@')[0]; return n ? n.charAt(0).toUpperCase() + n.slice(1) : 'A colleague'; }
function tiAgo(ts) { var m = Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 60000)); return m < 1 ? 'just now' : m === 1 ? '1 min ago' : m + ' min ago'; }

async function tiLock(id, action) {
  try {
    var res = await fetch('/.netlify/functions/admin-tender-lock', {
      method: 'POST', headers: adminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ id: id, action: action })
    });
    var d = {}; try { d = await res.json(); } catch (e) {}
    if (res.status === 409) {
      showToast(tiLockName(d.locked_by) + ' is already on this one', 'error');
    } else if (!res.ok) {
      throw new Error(d.error || ('failed (' + res.status + ')'));
    } else if (action === 'claim') {
      showToast('Yours now, nobody else can take it', 'success');
    } else if (action === 'takeover') {
      showToast('You have taken this one over', 'success');
    }
    await loadImportedTenders();
  } catch (e) { showToast('Error: ' + e.message, 'error'); }
}

// Best-effort: drop my claim once the tender is approved/rejected (it leaves the
// pending list anyway, this just keeps the row tidy). Never blocks the action.
function tiReleaseQuietly(id) {
  try {
    fetch('/.netlify/functions/admin-tender-lock', {
      method: 'POST', headers: adminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ id: id, action: 'release' })
    }).catch(function () {});
  } catch (e) {}
}

// ── Fit ranking ──
// Scores a pending tender so the best float to the top of the queue. Three
// signals, all from data we already hold: value (bigger = more worth bidding),
// care fit (core care work scores high, transport-type filler sinks), and time
// left to bid (enough runway is good, a few days or very far off is not).
var TI_FIT_STRONG = ['home care','domiciliary','homecare','supported living','supported accommodation','residential care','care home','nursing','reablement','extra care','learning disabilit','dementia','mental health','sensory','disabled children','disabled people','short breaks','respite','palliative','end of life','safeguarding','autism','substance misuse','drug and alcohol','carers','advocacy','day care','personal care','social care','home to school'];
var TI_FIT_WEAK = ['taxi','passenger assistant','mpv','minibus',' escort','interpreting','translation','pest control','grounds maintenance','catering'];
function tiScore(t) {
  var text = ((t.title || '') + ' ' + (t.description || '')).toLowerCase();
  var num = parseInt(String(t.value || '').replace(/[^0-9]/g, ''), 10) || 0;
  var vp = num >= 2000000 ? 4 : num >= 500000 ? 3 : num >= 100000 ? 2 : num > 0 ? 1 : 0;
  var strong = TI_FIT_STRONG.some(function(k){ return text.indexOf(k) !== -1; });
  var fp = 0;
  if (strong) fp += 3;
  if (t.is_cqc) fp += 1;
  if (!strong && TI_FIT_WEAK.some(function(k){ return text.indexOf(k) !== -1; })) fp -= 3;
  var rp = 0;
  if (t.deadline) {
    var days = Math.round((new Date(t.deadline).getTime() - Date.now()) / 86400000);
    rp = days < 5 ? -1 : days <= 60 ? 2 : days <= 120 ? 1 : 0;
  }
  return vp + fp + rp;
}
function tiFitTier(s) { return s >= 7 ? 'top' : s >= 4 ? 'good' : 'low'; }
function tiFitBadge(t) {
  var m = { top:  { bg:'#E1F5EE', fg:'#0F6E56', dot:'#1D9E75', label:'Top pick' },
            good: { bg:'#E1F5EE', fg:'#0F6E56', dot:'#5DCAA5', label:'Good fit' },
            low:  { bg:'#F1EFE8', fg:'#5F5E5A', dot:'#B4B2A9', label:'Low fit' } };
  var c = m[tiFitTier(tiScore(t))];
  return '<span style="display:inline-flex;align-items:center;gap:5px;background:' + c.bg + ';color:' + c.fg + ';font-size:0.7rem;font-weight:600;padding:3px 9px;border-radius:999px;white-space:nowrap;"><span style="width:7px;height:7px;border-radius:50%;background:' + c.dot + ';"></span>' + c.label + '</span>';
}

function tiRender() {
  var search = (document.getElementById('ti-search') ? document.getElementById('ti-search').value : '').toLowerCase();
  var cat    = '';
  var year   = document.getElementById('ti-year-filter') ? document.getElementById('ti-year-filter').value : '';

  var filtered = tiAllTenders.filter(function(t) {
    if (tiCurrentFilter === 'all') {
      if (t.status === 'expired') return false; // archive: shown under the Expired tab only
    } else if (tiCurrentFilter === 'live') {
      if (t.status === 'pending_review' || t.status === 'rejected' || t.status === 'expired') return false;
    } else if (t.status !== tiCurrentFilter) return false;
    if (cat && t.category !== cat) return false;
    if (year) {
      if (!t.deadline) return false;
      if (String(new Date(t.deadline).getFullYear()) !== year) return false;
    }
    if (window._tiSubFilter && tiSubcat(t) !== window._tiSubFilter) return false;
    if (search) {
      var text = ((t.title||'') + ' ' + (t.org||'') + ' ' + (t.buyer||'')).toLowerCase();
      if (!text.includes(search)) return false;
    }
    return true;
  });

  // Best match first on the review-oriented views, so strong, high-value, still
  // biddable tenders rise to the top of the pile instead of newest-first.
  if (tiCurrentFilter === 'pending_review' || tiCurrentFilter === 'all') {
    filtered.sort(function(a, b) { return tiScore(b) - tiScore(a); });
  }

  var list  = document.getElementById('ti-list');
  var empty = document.getElementById('ti-empty');
  if (!list) return;

  if (!filtered.length) {
    list.innerHTML = '';
    if (empty) empty.style.display = 'block';
    return;
  }
  if (empty) empty.style.display = 'none';

  list.onclick = function(e) {
    var ab = e.target.closest('[data-approve]');
    var rb = e.target.closest('[data-reject]');
    var cb = e.target.closest('[data-claim]');
    var lb = e.target.closest('[data-release]');
    var tb = e.target.closest('[data-takeover]');
    if (ab) tiApprove(ab.getAttribute('data-approve'));
    else if (rb) tiReject(rb.getAttribute('data-reject'));
    else if (cb) tiLock(cb.getAttribute('data-claim'), 'claim');
    else if (lb) tiLock(lb.getAttribute('data-release'), 'release');
    else if (tb) tiLock(tb.getAttribute('data-takeover'), 'takeover');
  };
  list.innerHTML = filtered.map(function(t) {
    var deadline    = t.deadline ? new Date(t.deadline).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}) : '-';
    var subKey      = tiSubcat(t);
    var subMeta     = TI_SUBCATS.filter(function(s){ return s.key === subKey; })[0] || { label:'Other', color:'#888780', icon:'ti-dots' };
    // Lock state (pending tenders only): free, mine, or held by a colleague.
    var isMine = tiLockedByMe(t);
    var lockedByOther = t.status === 'pending_review' && tiLockActive(t) && !isMine;
    var isOwnerMgr = window._adminRole === 'owner' || window._adminRole === 'manager';
    var lockChip = '';
    if (t.status === 'pending_review' && isMine) {
      lockChip = '<span style="display:inline-flex;align-items:center;gap:4px;background:#E1F5EE;color:#0F6E56;font-size:0.7rem;font-weight:600;padding:2px 9px;border-radius:999px;"><i class="ti ti-lock" style="font-size:12px;"></i>You&rsquo;re on this</span>' +
                 '<button data-release="' + t.id + '" style="background:none;border:none;color:var(--text-muted);font-size:0.72rem;cursor:pointer;padding:2px 4px;text-decoration:underline;">Release</button>';
    } else if (lockedByOther) {
      lockChip = '<span style="display:inline-flex;align-items:center;gap:4px;background:#F1EFE8;color:#444441;font-size:0.7rem;font-weight:600;padding:2px 9px;border-radius:999px;"><i class="ti ti-lock" style="font-size:12px;"></i>' + tiEsc(tiLockName(t.locked_by)) + ' is on this &middot; ' + tiAgo(t.locked_at) + '</span>';
    }

    var actions;
    if (t.status === 'pending_review') {
      if (isMine) {
        actions = '<button data-approve="' + t.id + '" style="background:#166534;color:#fff;border:none;padding:6px 13px;border-radius:7px;font-size:0.78rem;font-weight:600;cursor:pointer;">Approve</button>' +
                  '<button data-reject="' + t.id + '" style="background:#fff;color:#dc2626;border:1px solid #fca5a5;padding:6px 13px;border-radius:7px;font-size:0.78rem;cursor:pointer;">Reject</button>';
      } else if (lockedByOther) {
        actions = '<span style="color:var(--text-muted);font-size:0.74rem;font-style:italic;">Locked</span>' +
                  (isOwnerMgr ? '<button data-takeover="' + t.id + '" style="background:none;border:1px solid var(--border);color:var(--text-muted);font-size:0.72rem;padding:5px 10px;border-radius:7px;cursor:pointer;">Take over</button>' : '');
      } else {
        actions = '<button data-claim="' + t.id + '" style="background:#0F6E56;color:#fff;border:none;padding:6px 14px;border-radius:7px;font-size:0.78rem;font-weight:600;cursor:pointer;"><i class="ti ti-hand-finger" style="font-size:13px;vertical-align:-2px;margin-right:2px;"></i>I&rsquo;ll do this one</button>';
      }
    } else if (t.status === 'rejected') {
      actions = '<button data-approve="' + t.id + '" style="background:#e8f7ee;color:#166534;border:1px solid #9FE1CB;padding:6px 13px;border-radius:7px;font-size:0.78rem;cursor:pointer;">Re-approve</button>';
    } else {
      actions = '<button data-reject="' + t.id + '" style="background:#fff;color:#dc2626;border:1px solid #fca5a5;padding:6px 13px;border-radius:7px;font-size:0.78rem;cursor:pointer;">Remove</button>';
    }
    var statusPill = t.status === 'pending_review' ? '<span style="background:#fefce8;color:#92400e;font-size:0.7rem;font-weight:600;padding:3px 10px;border-radius:999px;">Pending</span>'
                   : t.status === 'rejected' ? '<span style="background:#fef2f2;color:#dc2626;font-size:0.7rem;font-weight:600;padding:3px 10px;border-radius:999px;">Rejected</span>'
                   : t.status === 'expired' ? '<span style="background:#f3f4f6;color:#6b7280;font-size:0.7rem;font-weight:600;padding:3px 10px;border-radius:999px;">Expired</span>'
                   : '<span style="background:#e8f7ee;color:#166534;font-size:0.7rem;font-weight:600;padding:3px 10px;border-radius:999px;">Live</span>';
    var link = t.source_url ? '<a href="' + t.source_url + '" target="_blank" style="background:#f3f4f6;color:#374151;font-size:0.7rem;font-weight:600;padding:2px 8px;border-radius:999px;text-decoration:none;">' + (t.source === 'find_a_tender' ? 'View on FAT ↗' : 'View on CF ↗') + '</a>' : '';

    return '<div style="background:#fff;border:' + (isMine ? '2px solid #1D9E75' : '1px solid var(--border)') + ';border-radius:12px;padding:15px 17px;">' +
      '<div style="display:flex;align-items:flex-start;gap:12px;">' +
        '<div style="flex:1;min-width:0;">' +
          '<div style="font-weight:600;font-size:0.88rem;color:var(--navy);margin-bottom:3px;">' + (t.title||'') + '</div>' +
          '<div style="font-size:0.76rem;color:var(--muted);margin-bottom:8px;">' + (t.buyer||t.org||'') + (t.value ? ' · ' + t.value : '') + ' · Deadline ' + deadline + '</div>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">' +
            '<span style="display:inline-flex;align-items:center;gap:4px;background:#f4f6f9;color:' + subMeta.color + ';font-size:0.7rem;font-weight:600;padding:2px 9px;border-radius:999px;"><i class="ti ' + subMeta.icon + '" style="font-size:12px;"></i>' + subMeta.label + '</span>' +
            link +
            lockChip +
          '</div>' +
        '</div>' +
        '<div style="display:flex;flex-direction:column;align-items:flex-end;gap:8px;flex-shrink:0;">' +
          (t.status === 'pending_review' ? tiFitBadge(t) : '') +
          statusPill +
          '<div style="display:flex;gap:6px;">' + actions + '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }).join('');
}

function catBg(cat) { return cat === 'care' ? '#e0f2fe' : '#fef3c7'; }
function catCol(cat) { return cat === 'care' ? '#0369a1' : '#92400e'; }

var tiPendingApproveId = null;

function tiApprove(id) {
  tiPendingApproveId = id;
  var t = tiAllTenders.find(function(x){ return x.id === id; });
  var modal = document.getElementById('ti-approve-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'ti-approve-modal';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(10,42,30,0.55);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;';
    modal.innerHTML =
      '<div style="background:#fff;border-radius:16px;max-width:480px;width:100%;padding:28px;box-shadow:0 24px 64px rgba(0,0,0,0.3);">' +
        '<div style="font-size:1.25rem;font-weight:800;color:#0a2a1e;margin-bottom:10px;">&#x26A0;&#xFE0F; Before you approve&hellip;</div>' +
        '<p style="font-size:0.95rem;color:#374151;line-height:1.55;margin-bottom:14px;">Have you got <strong>all the following documents</strong> ready to upload for this tender to go live?</p>' +
        '<div style="background:#f0fdf4;border:1.5px solid #bbf7d0;border-radius:10px;padding:14px 16px;margin-bottom:18px;">' +
          '<div style="font-weight:700;font-size:0.9rem;color:#166534;padding:4px 0;">&#x1F4C4; ITT (Invitation to Tender)</div>' +
          '<div style="font-weight:700;font-size:0.9rem;color:#166534;padding:4px 0;">&#x1F4CB; Service specification(s)</div>' +
          '<div style="font-weight:700;font-size:0.9rem;color:#166534;padding:4px 0;">&#x2753; Quality questions</div>' +
          '<div style="font-weight:700;font-size:0.9rem;color:#166534;padding:4px 0;">&#x1F3AF; Scoring criteria</div>' +
        '</div>' +
        '<p style="font-size:0.82rem;color:#6b7280;margin-bottom:18px;">The tender will sit in <strong>Cana &rarr; Needs attention</strong> until every document is uploaded and you set it live.</p>' +
        '<div style="display:flex;gap:10px;justify-content:flex-end;">' +
          '<button id="ti-approve-cancel" style="background:#f3f4f6;color:#374151;border:1px solid #e5e7eb;padding:10px 18px;border-radius:8px;font-weight:700;cursor:pointer;font-family:inherit;font-size:0.88rem;">Not yet</button>' +
          '<button id="ti-approve-confirm" style="background:#166534;color:#fff;border:none;padding:10px 22px;border-radius:8px;font-weight:700;cursor:pointer;font-family:inherit;font-size:0.88rem;">&#x2713; Yes &mdash; approve</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(modal);
    document.getElementById('ti-approve-cancel').onclick = function() { modal.style.display = 'none'; tiPendingApproveId = null; };
    document.getElementById('ti-approve-confirm').onclick = function() {
      modal.style.display = 'none';
      if (tiPendingApproveId) tiDoApprove(tiPendingApproveId);
      tiPendingApproveId = null;
    };
    modal.onclick = function(e) { if (e.target === modal) { modal.style.display = 'none'; tiPendingApproveId = null; } };
  } else {
    modal.style.display = 'flex';
  }
}

async function tiDoApprove(id) {
  try {
    var res = await adminPatchTender(id, { status: 'needs_docs' });
    if (!res.ok) {
      var errTxt = await res.text();
      throw new Error('DB update failed (' + res.status + '): ' + errTxt.substring(0, 120));
    }
    tiReleaseQuietly(id);
    tiAllTenders = tiAllTenders.map(function(t){ return t.id === id ? Object.assign({},t,{status:'needs_docs'}) : t; });
    tiUpdateStats(); tiRender();
    // Refresh the Cana panels so it appears in Needs Attention immediately
    if (typeof loadTenders === 'function') {
      await loadTenders();
      if (typeof renderCanaPanels === 'function') renderCanaPanels();
      if (typeof populateCanaTenderSelect === 'function') populateCanaTenderSelect();
    }
    showToast('Approved: upload documents in the Cana section, then set live', 'success');
  } catch(e) { showToast('Error: ' + e.message, 'error'); }
}

async function tiClearAllRejected() {
  var rejected = tiAllTenders.filter(function(t){ return t.status === 'rejected'; });
  if (!rejected.length) { showToast('No rejected tenders to clear', 'success'); return; }
  if (!confirm('Delete all ' + rejected.length + ' rejected tenders? This is permanent and cannot be undone.')) return;
  try {
    var res = await fetch('/.netlify/functions/clear-rejected', { method: 'POST', headers: adminHeaders() });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || ('Failed (' + res.status + ')'));
    tiAllTenders = tiAllTenders.filter(function(t){ return t.status !== 'rejected'; });
    tiUpdateStats(); tiRender();
    showToast('Cleared ' + (data.deleted || rejected.length) + ' rejected tenders', 'success');
  } catch(e) { showToast('Error: ' + e.message, 'error'); }
}

async function tiReject(id) {
  try {
    var res = await adminPatchTender(id, { status: 'rejected', rejected_at: new Date().toISOString() });
    tiReleaseQuietly(id);
    tiAllTenders = tiAllTenders.map(function(t){ return t.id === id ? Object.assign({},t,{status:'rejected'}) : t; });
    tiUpdateStats(); tiRender();
    showToast('Tender rejected', 'success');
  } catch(e) { showToast('Error: ' + e.message, 'error'); }
}

function tiPendingCount() {
  return tiAllTenders.filter(function(t){ return t.status === 'pending_review'; }).length;
}

async function runManualImport() {
  var btn    = document.getElementById('ti-import-btn');
  var status = document.getElementById('ti-import-status');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Importing...'; }
  if (status) status.textContent = 'Fetching from Contracts Finder and Find a Tender...';

  // import-tenders runs on a schedule too, and Netlify returns an empty body
  // when a scheduled function is called directly. So do NOT trust the response
  // body: measure how many tenders landed by reading the database before and
  // after, and poll while the import is still running.
  var before = tiPendingCount();

  try {
    // Background function (HTTP-invokable, runs up to 15 min). It returns 202
    // with no body and runs asynchronously, so we measure the result by polling
    // the database below rather than reading the response.
    var res = await fetch('/.netlify/functions/import-now-background', {
      method: 'POST',
      headers: adminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({}) // background uses a deep sweep (many pages, ~120 days)
    });

    // Read the body defensively. It may be empty (scheduled function) or JSON.
    var reported = null;
    try {
      var text = await res.text();
      if (text) { var parsed = JSON.parse(text); if (parsed && parsed.imported != null) reported = parsed.imported; }
    } catch (_) { /* empty or non-JSON body is expected, ignore */ }

    // A hard server error with nothing imported is a real failure.
    if (!res.ok && res.status >= 500 && reported === null) {
      throw new Error('the importer returned an error (status ' + res.status + ')');
    }

    // Poll the list until the pending count stops rising, so the number shown
    // is the true result whether the import ran quickly or in the background.
    if (status) status.textContent = 'Import running, a deep sweep can take a minute or two...';
    var last = before, stable = 0;
    for (var i = 0; i < 24; i++) {
      await new Promise(function(r){ setTimeout(r, 4000); });
      await loadImportedTenders();
      var now = tiPendingCount();
      if (now === last) { stable++; if (stable >= 2) break; }
      else { stable = 0; last = now; if (status) status.textContent = 'Importing... ' + now + ' pending so far'; }
    }

    var after = tiPendingCount();
    var added = (reported !== null) ? reported : Math.max(0, after - before);
    if (status) status.textContent = '✓ Import finished. ' + after + ' pending review' + (added ? ' (' + added + ' new this run)' : ' (nothing new)');
    showToast(added ? ('Imported ' + added + ' new tenders') : 'Import finished, nothing new', 'success');
  } catch(e) {
    if (status) status.textContent = '✗ Import failed: ' + e.message;
    showToast('Import failed', 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '⬇ Import Now'; }
  }
}

// Manually add one tender from a pasted Find a Tender link.
async function addTenderByLink() {
  var input = document.getElementById('ti-add-url');
  var btn = document.getElementById('ti-add-btn');
  var status = document.getElementById('ti-add-status');
  var url = (input && input.value || '').trim();
  if (!url) { if (status) { status.style.color = '#dc2626'; status.textContent = 'Paste a link first.'; } return; }
  if (btn) { btn.disabled = true; btn.textContent = 'Adding...'; }
  if (status) { status.style.color = 'var(--text-muted)'; status.textContent = 'Fetching the notice...'; }
  try {
    var res = await fetch('/.netlify/functions/add-tender', {
      method: 'POST',
      headers: adminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ url: url })
    });
    var data = await res.json();
    if (data.added) {
      if (status) { status.style.color = '#166534'; status.textContent = '✓ Added: ' + data.title + ' (' + data.category + '). It is now pending review below.'; }
      if (input) input.value = '';
      if (typeof loadImportedTenders === 'function') await loadImportedTenders();
      if (typeof showToast === 'function') showToast('Tender added', 'success');
    } else if (data.duplicate) {
      if (status) { status.style.color = 'var(--text-muted)'; status.textContent = 'Already in Cana: ' + data.title + ' (' + data.status + ').'; }
    } else {
      if (status) { status.style.color = '#dc2626'; status.textContent = '✗ ' + (data.error || 'Could not add that tender.'); }
    }
  } catch (e) {
    if (status) { status.style.color = '#dc2626'; status.textContent = '✗ Could not add: ' + e.message; }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Add tender'; }
  }
}


// Gently refresh the import list while it is on screen, so a colleague's claim
// (or a released one) shows up within a few seconds without a manual reload. The
// offsetParent guard means it only runs when the Imports page is actually visible.
setInterval(function() {
  var list = document.getElementById('ti-list');
  if (list && list.offsetParent !== null) loadImportedTenders();
}, 20000);

// Update sidebar badge on admin load (not just when page opened)
document.addEventListener('DOMContentLoaded', function() {
  setTimeout(async function() {
    try {
      var res = await fetch('/.netlify/functions/get-import-tenders', { headers: adminHeaders() });
      var data = await res.json();
      var badge = document.getElementById('sbImport');
      if (badge && Array.isArray(data)) badge.textContent = data.filter(function(t){ return t.status === 'pending_review'; }).length;
    } catch(e) {}
  }, 800);
});
