// Admin ITX board: tenders members have assigned to ITX managed procurement.
// Writers (and any admin) claim a job and move it through the pipeline to
// submission. Data from admin-itx-list; actions go to admin-itx-update.

var _itxAll = [];
var _itxMe = '';
var _itxFilter = 'all';

var ITX_STAGES = [
  { k: 'new', label: 'New' },
  { k: 'in_progress', label: 'In progress' },
  { k: 'awaiting_info', label: 'Awaiting client info' },
  { k: 'qa', label: 'Quality assurance' },
  { k: 'awaiting_client', label: 'Awaiting client sign-off' },
  { k: 'submitted', label: 'Submitted' },
  { k: 'closed', label: 'Closed' }
];

function itxEsc(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function itxStageLabel(k) { for (var i = 0; i < ITX_STAGES.length; i++) { if (ITX_STAGES[i].k === k) return ITX_STAGES[i].label; } return k; }
function itxRef(id) { return 'ITX-' + String(id || '').replace(/[^a-z0-9]/gi, '').slice(-6).toUpperCase(); }
function itxName(email) { return String(email || '').split('@')[0] || email || ''; }
function itxFmt(d) {
  if (!d) return '';
  try { return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); }
  catch (e) { return ''; }
}

function itxStatusMeta(st) {
  if (st === 'closed') return { bg: '#dcfce7', fg: '#166534', bar: '#16a37b' };
  if (st === 'submitted') return { bg: '#dcfce7', fg: '#166534', bar: '#16a37b' };
  if (st === 'awaiting_client') return { bg: '#ede9fe', fg: '#6d28d9', bar: '#7c3aed' };
  if (st === 'qa') return { bg: '#e1f7fa', fg: '#0891a3', bar: '#0891a3' };
  if (st === 'awaiting_info') return { bg: '#fef3c7', fg: '#92400e', bar: '#d97706' };
  if (st === 'in_progress') return { bg: '#e1f7fa', fg: '#0891a3', bar: '#0891a3' };
  return { bg: '#fef9c3', fg: '#854d0e', bar: '#e0a93b' }; // new
}

function itxPaintBadge(n) {
  var b = document.getElementById('sbItx');
  if (!b) return;
  b.textContent = n;
  if (n > 0) { b.style.background = '#dc2626'; b.style.color = '#fff'; b.style.fontWeight = '700'; }
  else { b.style.background = ''; b.style.color = ''; b.style.fontWeight = ''; }
}

async function itxRefreshBadge() {
  try {
    var res = await fetch('/.netlify/functions/admin-itx-list', { headers: adminHeaders() });
    if (!res.ok) return;
    var d = await res.json();
    itxPaintBadge((d.counts && d.counts.new) || 0);
  } catch (e) {}
}

async function loadItx() {
  var list = document.getElementById('itx-list');
  if (list) list.innerHTML = '<div style="color:var(--text-muted);font-size:0.85rem;padding:1rem;">Loading...</div>';
  try {
    var res = await fetch('/.netlify/functions/admin-itx-list', { headers: adminHeaders() });
    var data = await res.json();
    if (!res.ok) throw new Error((data && data.error) || 'Failed to load');
    _itxAll = (data && data.jobs) || [];
    _itxMe = (data && data.me) || '';
    itxRenderCapacity(data.counts || {}, data.byWriter || {});
    itxPaintBadge((data.counts && data.counts.new) || 0);
    itxRender();
  } catch (e) {
    if (list) list.innerHTML = '<div style="color:#dc2626;font-size:0.85rem;padding:1rem;">Could not load ITX board: ' + itxEsc(e.message) + '</div>';
  }
}

function itxCapCard(label, value, color) {
  return '<div style="background:#fff;border-radius:10px;padding:12px 14px;box-shadow:var(--card-shadow);">' +
    '<div style="font-size:0.68rem;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted);">' + label + '</div>' +
    '<div style="font-size:1.5rem;font-weight:800;color:' + color + ';margin-top:3px;">' + value + '</div></div>';
}

function itxRenderCapacity(counts, byWriter) {
  var box = document.getElementById('itx-capacity');
  if (!box) return;
  var writers = Object.keys(byWriter || {});
  var whoHtml = writers.length
    ? writers.map(function (w) { return itxEsc(itxName(w)) + ' ' + byWriter[w]; }).join(' · ')
    : 'Nobody on yet';
  box.innerHTML =
    itxCapCard('New', counts.new || 0, '#854d0e') +
    itxCapCard('In progress', counts.in_progress || 0, '#0891a3') +
    itxCapCard('Open total', counts.open || 0, '#0b1929') +
    itxCapCard('Submitted', counts.submitted || 0, '#166534') +
    '<div style="background:#fff;border-radius:10px;padding:12px 14px;box-shadow:var(--card-shadow);">' +
      '<div style="font-size:0.68rem;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted);">Writers on now</div>' +
      '<div style="font-size:0.84rem;font-weight:700;color:var(--text);margin-top:7px;line-height:1.5;">' + whoHtml + '</div></div>';
}

function itxSetFilter(f, btn) {
  _itxFilter = f;
  ['all', 'mine', 'new', 'open', 'submitted'].forEach(function (k) {
    var el = document.getElementById('itx-tab-' + k);
    if (el) el.className = 'ti-tab' + (k === f ? ' active' : '');
  });
  itxRender();
}

function itxRender() {
  var list = document.getElementById('itx-list');
  var empty = document.getElementById('itx-empty');
  if (!list) return;

  var openSet = ['new', 'in_progress', 'awaiting_info', 'qa', 'awaiting_client'];
  var rows = _itxAll.filter(function (j) {
    var st = j.status || 'new';
    if (_itxFilter === 'mine') return j.assigned_to && j.assigned_to === _itxMe;
    if (_itxFilter === 'new') return st === 'new';
    if (_itxFilter === 'open') return openSet.indexOf(st) !== -1;
    if (_itxFilter === 'submitted') return st === 'submitted' || st === 'closed';
    return true;
  });

  var weight = { new: 0, in_progress: 1, awaiting_info: 2, qa: 3, awaiting_client: 4, submitted: 5, closed: 6 };
  rows.sort(function (a, b) {
    var wa = weight[a.status] != null ? weight[a.status] : 0;
    var wb = weight[b.status] != null ? weight[b.status] : 0;
    if (wa !== wb) return wa - wb;
    return new Date(b.created_at) - new Date(a.created_at);
  });

  if (!rows.length) { list.innerHTML = ''; if (empty) empty.style.display = 'block'; return; }
  if (empty) empty.style.display = 'none';

  list.innerHTML = rows.map(function (j) {
    var st = j.status || 'new';
    var m = itxStatusMeta(st);
    var who = j.assigned_to ? ' · ' + itxEsc(itxName(j.assigned_to)) : '';

    var controls;
    if (st === 'new') {
      controls = '<button onclick="itxAction(\'' + itxEsc(j.id) + '\',\'claim\',this)" style="background:#00C9E0;border:none;color:#042c33;font-size:0.76rem;font-weight:700;padding:7px 14px;border-radius:8px;cursor:pointer;">Claim</button>';
    } else {
      var opts = ITX_STAGES.map(function (s) {
        return '<option value="' + s.k + '"' + (s.k === st ? ' selected' : '') + '>' + s.label + '</option>';
      }).join('');
      controls = '<select onchange="itxSetStatus(\'' + itxEsc(j.id) + '\',this.value,this)" style="font-size:0.76rem;font-weight:600;padding:6px 10px;border-radius:8px;border:1px solid var(--border);background:#fff;color:var(--text);cursor:pointer;">' + opts + '</select>';
    }

    return '<div style="background:#fff;border-radius:10px;box-shadow:var(--card-shadow);padding:13px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;border-left:4px solid ' + m.bar + ';' + (st === 'closed' ? 'opacity:0.82;' : '') + '">' +
      '<div style="min-width:0;">' +
        '<div style="font-size:0.9rem;font-weight:600;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + itxEsc(j.tender_title || 'Tender') + '</div>' +
        '<div style="font-size:0.76rem;color:var(--text-muted);margin-top:3px;">' +
          '<span style="font-family:monospace;color:#0ea5b7;">' + itxRef(j.id) + '</span> · ' +
          itxEsc(j.client_email || '') + ' · assigned ' + itxFmt(j.created_at) + who +
        '</div>' +
        (j.outcome ? '<div style="margin-top:6px;"><span style="background:#eef2ff;color:#3730a3;font-size:0.7rem;font-weight:700;padding:2px 9px;border-radius:999px;">Outcome: ' + itxEsc(j.outcome) + '</span></div>' : '') +
      '</div>' +
      '<div style="display:flex;flex-direction:column;align-items:flex-end;gap:7px;flex-shrink:0;">' +
        '<span style="background:' + m.bg + ';color:' + m.fg + ';font-size:0.7rem;font-weight:700;padding:3px 10px;border-radius:999px;white-space:nowrap;">' + itxEsc(itxStageLabel(st)) + '</span>' +
        controls +
      '</div>' +
    '</div>';
  }).join('');
}

function itxSetStatus(id, status, el) {
  if (status === 'closed' && !confirm('Close this ITX job?')) { loadItx(); return; }
  itxAction(id, 'set_status', el, { status: status });
}

async function itxAction(id, action, el, extra) {
  if (el) { el.disabled = true; }
  try {
    var payload = Object.assign({ id: id, action: action }, extra || {});
    var res = await fetch('/.netlify/functions/admin-itx-update', {
      method: 'POST', headers: adminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    var d = await res.json();
    if (!res.ok) throw new Error((d && d.error) || 'failed');
    if (typeof showToast === 'function') showToast(action === 'claim' ? 'Claimed, it is yours' : 'Updated', 'success');
    loadItx();
  } catch (e) {
    if (typeof showToast === 'function') showToast('Error: ' + e.message, 'error'); else alert('Error: ' + e.message);
    if (el) el.disabled = false;
  }
}
