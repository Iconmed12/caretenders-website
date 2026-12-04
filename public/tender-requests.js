// S.A.T. (Send a Tender) dashboard. Lets a logged-in customer send us a link to
// a tender they cannot find on Cana, shows their monthly allowance (shared across
// the company), and lists their past requests with a Generate button once a
// request is ready. Relies on the page's global `sb` Supabase client. All figures
// and statuses come from /.netlify/functions/tender-request-mine (real data).

(function () {
  var linkEl = document.getElementById('tr-link');
  var noteEl = document.getElementById('tr-note');
  var sendEl = document.getElementById('tr-send');
  var msgEl  = document.getElementById('tr-msg');
  var mineEl = document.getElementById('tr-mine');
  var allowSV = document.getElementById('sat-allow');
  var usedSV  = document.getElementById('sat-used');
  var remSV   = document.getElementById('sat-remaining');
  var remainLine = document.getElementById('tr-remain-line');
  var viewAll = document.getElementById('tr-viewall');
  if (!sendEl || typeof sb === 'undefined') return;

  function setLock(locked) {
    if (sendEl) sendEl.disabled = locked;
    if (linkEl) linkEl.disabled = locked;
    if (noteEl) noteEl.disabled = locked;
  }

  function applyAllowance(data) {
    if (!data) return;
    if (data.unlimited) {
      if (allowSV) allowSV.textContent = 'Unlimited';
      if (usedSV)  usedSV.textContent = data.used_this_month || 0;
      if (remSV)   remSV.textContent = '∞';
      if (remainLine) { remainLine.textContent = 'Unlimited on your plan'; remainLine.style.color = 'var(--teal-dk)'; }
      setLock(false);
      return;
    }
    var lim = data.limit || 0;
    var used = data.used_this_month || 0;
    var rem = (data.remaining != null) ? data.remaining : Math.max(0, lim - used);
    if (allowSV) allowSV.textContent = lim;
    if (usedSV)  usedSV.textContent = used;
    if (remSV)   remSV.textContent = rem;
    if (remainLine) {
      remainLine.textContent = rem > 0 ? (rem + ' request' + (rem === 1 ? '' : 's') + ' remaining') : 'No requests remaining';
      remainLine.style.color = rem > 0 ? 'var(--teal-dk)' : '#b91c1c';
    }
    var locked = rem <= 0;
    setLock(locked);
    if (locked && msgEl) {
      msgEl.textContent = 'You have used your ' + lim + ' S.A.T. request' + (lim > 1 ? 's' : '') + ' this month' + (data.shared ? ' (shared across your company)' : '') + '. Purchase additional requests or upgrade for more.';
      msgEl.style.color = '#b91c1c';
    }
  }

  async function token() {
    try { var r = await sb.auth.getSession(); return r && r.data && r.data.session ? r.data.session.access_token : null; }
    catch (e) { return null; }
  }

  function chip(status) {
    var map = {
      new:           { t: 'Received',          bg: '#eef2ff', fg: '#4338ca', dot: '#6366f1' },
      sourcing:      { t: 'In progress',       bg: '#fff7e6', fg: '#b45309', dot: '#f59e0b' },
      ready:         { t: 'Ready to generate', bg: '#ecfdf5', fg: '#047857', dot: '#10b981' },
      cannot_source: { t: 'Action required',   bg: '#fef2f2', fg: '#b91c1c', dot: '#ef4444' }
    };
    var c = map[status] || map.new;
    return '<span class="tr-chip" style="background:' + c.bg + ';color:' + c.fg + ';">' +
      '<span style="width:6px;height:6px;border-radius:50%;background:' + c.dot + ';"></span>' + c.t + '</span>';
  }

  function esc(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  // Tidy version of the link (host + path, no messy query string).
  function pretty(link) {
    try { var u = new URL(link); return esc((u.hostname + u.pathname).replace(/^www\./, '').replace(/\/$/, '')); }
    catch (e) { return esc(String(link).split('?')[0]); }
  }
  function hostOf(link) {
    try { return esc(new URL(link).hostname.replace(/^www\./, '')); } catch (e) { return ''; }
  }

  async function loadMine() {
    var tk = await token();
    if (!tk) return;
    try {
      var res = await fetch('/.netlify/functions/tender-request-mine', { headers: { Authorization: 'Bearer ' + tk } });
      var data = await res.json();
      applyAllowance(data);
      var rows = (data && data.requests) || [];
      if (!rows.length) {
        mineEl.innerHTML = '<div class="tr-empty">No tender requests yet. Paste a link above to send your first.</div>';
        if (viewAll) viewAll.style.display = 'none';
        return;
      }
      var html = '<div class="tr-head"><span>Tender reference</span><span>Requested</span><span style="text-align:right">Status</span></div>';
      rows.slice(0, 8).forEach(function (r) {
        var when = r.created_at ? new Date(r.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
        var host = hostOf(r.link);
        var cell;
        if (r.status === 'ready' && r.tender_id) {
          cell = '<div class="tr-status-cell"><a class="tr-gen" href="/cana.html?tender=' + encodeURIComponent(r.tender_id) + '">Generate <span style="font-size:0.95rem;line-height:1;">&rarr;</span></a></div>';
        } else {
          cell = '<div class="tr-status-cell">' + chip(r.status) + '</div>';
        }
        html += '<div class="tr-row">' +
          '<div class="tr-ref">' + pretty(r.link) + (host ? '<small>' + host + '</small>' : '') + '</div>' +
          '<div class="tr-when">' + when + '</div>' + cell + '</div>';
      });
      mineEl.innerHTML = html;
      if (viewAll) viewAll.style.display = rows.length > 8 ? 'inline' : 'none';
    } catch (e) { /* silent */ }
  }

  sendEl.addEventListener('click', async function () {
    var link = (linkEl.value || '').trim();
    msgEl.textContent = '';
    msgEl.style.color = '';
    if (!link) { msgEl.textContent = 'Please paste the tender link.'; msgEl.style.color = '#b91c1c'; return; }
    if (!/^https?:\/\/.+/i.test(link)) { msgEl.textContent = 'That does not look like a link. It should start with http.'; msgEl.style.color = '#b91c1c'; return; }
    var tk = await token();
    if (!tk) { msgEl.textContent = 'Please sign in again to send a request.'; msgEl.style.color = '#b91c1c'; return; }

    sendEl.disabled = true;
    var original = sendEl.innerHTML;
    sendEl.textContent = 'Sending...';
    try {
      var res = await fetch('/.netlify/functions/tender-request-create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tk },
        body: JSON.stringify({ link: link, note: (noteEl.value || '').trim() })
      });
      var data = await res.json();
      if (!res.ok) { msgEl.textContent = (data && data.error) || 'Something went wrong. Please try again.'; msgEl.style.color = '#b91c1c'; }
      else {
        msgEl.textContent = 'Got it. We are on it and will email you when it is ready.';
        msgEl.style.color = '#166534';
        linkEl.value = ''; noteEl.value = '';
        loadMine();
      }
    } catch (e) {
      msgEl.textContent = 'Something went wrong. Please try again.'; msgEl.style.color = '#b91c1c';
    } finally {
      sendEl.disabled = false; sendEl.innerHTML = original;
    }
  });

  loadMine();
})();
