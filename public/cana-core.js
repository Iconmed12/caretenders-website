
  let tenderId = null;
  let tenderData = null;
  let generatedResponses = [];
  let currentSessionId = null;
  const SUPABASE_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';
  const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlncGpmcG5jZnVhd2lrb3l6ZmNkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA1OTE5NDEsImV4cCI6MjA5NjE2Nzk0MX0.7s3EEk5pJzwJm8jrY4c6XNN2hga2LB1AEWb_vsxNakA';

  // Get URL params
  const params = new URLSearchParams(window.location.search);
  tenderId = params.get('tender');

  // The writer is membership-only, including during slow startup.
  function entryMessage(title, message, label, href) {
    showState('entry');
    document.getElementById('entry-title').textContent = title;
    document.getElementById('entry-message').textContent = message;
    document.getElementById('entry-spinner').style.display = 'none';
    var a = document.getElementById('entry-action');
    a.textContent = label;
    a.href = href;
    a.hidden = false;
    a.style.display = 'inline-block';
  }

  function loginUrl() {
    return '/login.html?redirect=' + encodeURIComponent(location.pathname + location.search);
  }

  function retryEntry(message) {
    entryMessage('Could not load your tender', message, 'Try again', location.pathname + location.search);
  }

  if (!tenderId) {
    entryMessage('No tender selected', 'Choose an opportunity to start your bid.', 'View opportunities', '/tenders.html');
  } else {
    var _hasToken = false;
    try { _hasToken = !!localStorage.getItem('sb-igpjfpncfuawikoyzfcd-auth-token'); } catch (e) {}
    if (!_hasToken) {
      window.location.replace(loginUrl());
    } else {
      window._sessionHint = true;
      var _entryTimer = setTimeout(function () {
        retryEntry('This is taking longer than expected. You can wait here or try again.');
      }, 12000);
      initMemberExperience().catch(function () {
        retryEntry('Your details could not be loaded. Please try again.');
      }).finally(function () { clearTimeout(_entryTimer); });
    }
  }

  function showProcessingScreen(jobId, email) {
    showState('loading');
    // Move the step tracker to the final step instead of leaving it stranded.
    setStep(5);
    var h3 = document.querySelector('#state-loading .loading-state h3');
    var p  = document.querySelector('#state-loading .loading-state p');
    var spinner = document.querySelector('#state-loading .loading-state .loading-spinner');
    if (spinner) spinner.style.display = 'none';
    // Members pay nothing (it is included), so do not tell them "Payment received".
    var isMember = !!window._isMember;
    if (h3) { h3.innerHTML = isMember ? '&#9989; You are all set, Cana is writing your bid' : '&#9989; Payment received, Cana is on it'; }
    if (p)  { p.innerHTML =
      'Your bid responses will be sent to <strong>' + (email||'your email') + '</strong> as Word documents.<br><br>' +
      '<span style="color:var(--muted);font-size:0.88em;">Cana is researching your local area and writing your responses in full. Please allow up to a couple of hours for your documents to arrive by email; there is no need to keep this page open. ' +
      'If nothing has arrived after that, please email <strong>hello@getcana.co.uk</strong></span>'; }


  }

  var STAGES = [
    { key: 'pending',              label: 'Payment confirmed',           icon: '💳' },
    { key: 'processing',           label: 'Reading tender specification', icon: '📄' },
    { key: 'generating_responses', label: 'Writing bid responses',        icon: '✍️' },
    { key: 'completing_sq',        label: 'Preparing draft PSQ answers',           icon: '📋' },
    { key: 'building_documents',   label: 'Building Word documents',      icon: '📝' },
    { key: 'sending_email',        label: 'Sending to your email',        icon: '📧' },
    { key: 'complete',             label: 'Done!',                        icon: '✅' }
  ];

  function renderTracker(currentStatus) {
    var currentIdx = STAGES.findIndex(function(s){ return s.key === currentStatus; });
    if (currentIdx === -1) currentIdx = 0;
    var email = window._companyDetails && window._companyDetails.email || '';
    var stage = STAGES[currentIdx];
    var isComplete = currentStatus === 'complete';

    // Mini progress dots
    var dots = STAGES.map(function(s, i) {
      var cls = i < currentIdx ? 'tracker-dot done' : (i === currentIdx ? 'tracker-dot active' : 'tracker-dot');
      return '<div class="' + cls + '"></div>';
    }).join('');

    var html = '<div class="cana-tracker">' +
      '<div class="cana-tracker-title">' + (isComplete ? '✅ Your documents are ready' : 'Cana is preparing your documents') + '</div>' +
      '<div class="cana-tracker-email">' + (isComplete ? 'Sent to <strong>' + email + '</strong>' : 'Will be sent to <strong>' + email + '</strong> as Word documents') + '</div>' +
      '<div class="tracker-dots">' + dots + '</div>' +
      '<div class="tracker-current-stage ' + (isComplete ? 'stage-complete' : '') + '">' +
        '<div class="tracker-current-icon">' + stage.icon + '</div>' +
        '<div class="tracker-current-label">' + stage.label + '</div>' +
        '<div class="tracker-current-step">Step ' + (currentIdx + 1) + ' of ' + STAGES.length + '</div>' +
        (!isComplete ? '<div class="tracker-progress-bar"><div class="tracker-progress-fill"></div></div>' : '') +
      '</div>' +
      '<div class="tracker-completed-list">';

    for (var i = 0; i < currentIdx; i++) {
      html += '<div class="tracker-done-item">✓ ' + STAGES[i].label + '</div>';
    }

    html += '</div></div>';
    return html;
  }

  function showProcessingTracker(status) {
    var loadingState = document.querySelector('#state-loading .loading-state');
    if (!loadingState) return;
    var spinner = loadingState.querySelector('.loading-spinner');
    if (spinner) spinner.style.display = 'none';
    var h3 = loadingState.querySelector('h3');
    var p  = loadingState.querySelector('p');
    if (h3) h3.style.display = 'none';
    if (p)  p.innerHTML = renderTracker(status);
  }

  async function pollJobStatus(jobId) {
    if (!jobId) return;
    var maxPolls = 72;
    var polls = 0;
    console.log('Polling job silently:', jobId);

    var interval = setInterval(async function() {
      polls++;
      if (polls > maxPolls) {
        clearInterval(interval);
        return; // Simple message already showing, just stop polling
      }
      try {
        var res = await fetch('/.netlify/functions/get-cana-result?jobId=' + encodeURIComponent(jobId), {headers:{Authorization:'Bearer '+(window._authToken||'')}});
        var job = await res.json();
        console.log('Job status:', job.status);
        if (job.status === 'complete') {
          clearInterval(interval);
          showJobComplete(job, false);
        } else if (job.status === 'error') {
          clearInterval(interval);
          showJobComplete(job, false, job.error || null);
        }
      } catch(e) { console.log('Poll error:', e.message); }
    }, 5000);
  }

  function showJobComplete(job, timedOut, errorMsg) {
    var email = (window._companyDetails && window._companyDetails.email) || 'your email';
    showState('loading');
    var h3 = document.querySelector('#state-loading .loading-state h3');
    var p  = document.querySelector('#state-loading .loading-state p');
    var spinner = document.querySelector('#state-loading .loading-state .loading-spinner');
    if (spinner) spinner.style.display = 'none';

    if (errorMsg) {
      if (h3) h3.textContent = 'Something went wrong';
      if (p)  p.innerHTML = 'Our team has been notified. Please email <strong>hello@getcana.co.uk</strong> with your payment reference and we will send your documents manually, usually within a couple of hours.';
    } else {
      if (h3) h3.innerHTML = '✅ Your documents are on their way';
      if (p)  p.innerHTML =
        'Your bid responses have been sent to <strong>' + email + '</strong> as Word documents.<br><br>' +
        '<span style="font-size:0.85em;color:var(--muted);">Check your spam folder if you don\'t see it within 5 minutes. If you need help email hello@getcana.co.uk</span>';
    }
  }


  async function saveResponses(sid) {
    const res = await fetch('/.netlify/functions/save-cana-response', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: sid,
        tenderId: tenderId,
        responses: generatedResponses
      })
    });
    const result = await res.json();
    if (!res.ok) {
      console.log('Save failed:', result.error);
    } else {
      console.log('Responses saved successfully:', sid);
    }
  }



  async function loadTender(sess) {
    const res = await fetch('/.netlify/functions/get-tender-full?id=' + encodeURIComponent(tenderId), {headers:{Authorization:'Bearer '+sess.token}});
    if (!res.ok) throw new Error('Tender could not be loaded');
    tenderData = await res.json();
    if (!tenderData || tenderData.error) throw new Error('Tender could not be loaded');
    window._tenderData = tenderData;
    document.getElementById('tender-title').textContent = tenderData.title || '';
    document.getElementById('tender-org').textContent = tenderData.org || tenderData.organisation || '';
    document.getElementById('tender-value').textContent = tenderData.value || '';
    document.getElementById('tender-deadline').textContent = tenderData.deadline ? 'Closes ' + tenderData.deadline : '';
    ['tender-org','tender-value','tender-deadline'].forEach(id => {
      const el = document.getElementById(id);
      if (!el.textContent.trim()) el.style.display = 'none';
    });
    document.getElementById('paywall-btn').href = '/become-member.html';
  }

  function setStep(n) {
    [1,2,3,4,5].forEach(i => {
      const el = document.getElementById('step'+i);
      if (!el) return;
      el.classList.remove('active','done');
      if (i < n) el.classList.add('done');
      if (i === n) el.classList.add('active');
    });
  }

  function showState(name) {
    if (window._memberProfile && (name === 'form' || name === 'ch')) name = 'member';
    document.querySelectorAll('.state').forEach(s => s.classList.remove('active'));
    document.getElementById('state-' + name).classList.add('active');
    var steps = document.querySelector('.steps-bar');
    if (steps) steps.style.display = name === 'entry' || name === 'member' || window._isMember ? 'none' : '';
  }

  async function generateResponses() {
    const name     = document.getElementById('f-name').value.trim();
    const founded  = document.getElementById('f-founded').value.trim();
    const staff    = document.getElementById('f-staff').value.trim();
    const cqc      = document.getElementById('f-cqc').value;
    const services = document.getElementById('f-services').value.trim();
    const regions  = document.getElementById('f-regions').value.trim();
    const experience = document.getElementById('f-experience').value.trim();
    const achievements = document.getElementById('f-achievements').value.trim();
    const policies = document.getElementById('f-policies').value.trim();
    const accreditations = document.getElementById('f-accreditations').value.trim();
    const kpis = document.getElementById('f-kpis').value.trim();

    const errEl = document.getElementById('form-error');
    const email = document.getElementById('f-email').value.trim();
    var missing = [];
    if (!name) missing.push('organisation name');
    if (!founded) missing.push('year founded');
    if (!staff) missing.push('number of staff');
    if (!cqc) missing.push('CQC status');
    if (!services) missing.push('services');
    if (!regions) missing.push('regions');
    if (!email) missing.push('email');
    if (missing.length) {
      errEl.textContent = 'Please complete: ' + missing.join(', ') + '.';
      errEl.style.display = '';
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    errEl.style.display = 'none';

    // Show CH lookup step before generating
    setStep(2);
    showState('ch');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    window._companyDetails = { name, founded, staff, cqc, services, regions, experience, achievements, policies, accreditations, kpis, email };
    checkMembership(email);
  }

  // ── On page load: detect member and route to the right experience ──
  async function initMemberExperience() {
    var sess = await getAuthSession();
    if (!sess || !sess.email) {
      entryMessage('Sign-in could not be confirmed', 'Refresh the page or sign in again to continue.', 'Member login', loginUrl());
      return;
    }
    window._authToken = sess.token;
    if (params.get('review_job')) {
      await loadTender(sess);
      window._isMember = true;
      try {
        var resumed = await fetch('/.netlify/functions/member-start',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+sess.token},body:JSON.stringify({resumeJob:params.get('review_job')})});
        var rd=await resumed.json();
        if(!resumed.ok)throw new Error(rd.error||'Could not confirm payment');
        for(var i=sessionStorage.length-1;i>=0;i--){var k=sessionStorage.key(i);if(k&&k.indexOf('cana-review-request:'+tenderId+':')===0)sessionStorage.removeItem(k);}
        showProcessingScreen(rd.jobId,rd.email);
        pollJobStatus(rd.jobId);
      } catch(e) {
        entryMessage('Could not confirm your review', 'If you have paid, please contact hello@getcana.co.uk before purchasing again.', 'My dashboard', '/dashboard.html');
      }
      return;
    }

    // Fetch all three resources together, with no duplicate email or profile lookup.
    var [memRes, profile] = await Promise.all([
      checkMembership(sess.email),
      loadSavedProfile(sess),
      loadTender(sess)
    ]);
    if (memRes.unauthorised) {
      entryMessage('Please sign in again', 'Your session could not be verified.', 'Member login', loginUrl());
    } else if (memRes.unavailable) {
      retryEntry('We could not verify your membership at the moment. Please try again.');
    } else if (!memRes.member || !memRes.verified) {
      entryMessage('Membership required', 'An active Cana membership is needed to generate responses.', 'My dashboard', '/dashboard.html');
    } else if (!profile) {
      entryMessage('Complete your company profile', 'Save your company details once in your profile before generating.', 'My profile', '/profile.html');
    } else {
      showMemberDashboard(sess.email, memRes, profile);
    }
  }

  // Fill the Cana company form from a saved company_profiles row
  function prefillFormFromProfile(p, email) {
    var cpData = p.ch_data ? (typeof p.ch_data === 'string' ? (function(){ try { return JSON.parse(p.ch_data); } catch(e){ return {}; } })() : p.ch_data) : {};
    var map = {
      'f-name':          p.company_name || cpData.company_name || '',
      'f-founded':       p.founded_year || p.year_founded || '',
      'f-staff':         p.total_staff || p.staff_count || '',
      'f-services':      p.services || '',
      'f-regions':       p.regions || '',
      'f-experience':    p.experience || '',
      'f-achievements':  p.achievements || '',
      'f-policies':      p.policies || '',
      'f-accreditations':p.accreditations || '',
      'f-kpis':          p.kpis || ''
    };
    Object.keys(map).forEach(function(id){
      var el = document.getElementById(id);
      if (el && map[id] && !el.value) el.value = map[id];
    });
    // CQC dropdown: profile and form word these differently, so match on the
    // rating keyword (Outstanding / Good / Requires Improvement / etc)
    var cqcEl = document.getElementById('f-cqc');
    if (cqcEl && p.cqc_status) {
      var ps = p.cqc_status.toLowerCase();
      var key = ps.indexOf('outstanding') >= 0 ? 'outstanding'
              : ps.indexOf('good') >= 0 ? 'good'
              : ps.indexOf('requires') >= 0 ? 'requires'
              : ps.indexOf('inadequate') >= 0 ? 'inadequate'
              : ps.indexOf('awaiting') >= 0 ? 'awaiting'
              : ps.indexOf('not yet') >= 0 ? 'not yet'
              : ps.indexOf('not applicable') >= 0 ? 'not applicable'
              : ps.indexOf('registered') >= 0 ? 'registered' : '';
      for (var i=0;i<cqcEl.options.length;i++){
        var optTxt = (cqcEl.options[i].value + ' ' + cqcEl.options[i].text).toLowerCase();
        if (key && optTxt.indexOf(key) >= 0){ cqcEl.selectedIndex = i; break; }
      }
    }
    // Stash company number so the CH lookup step can be skipped
    if (p.company_number) window._savedCompanyNumber = p.company_number;
    // Stash key_people + contract_examples so generation uses them
    window._savedProfileExtras = { key_people: p.key_people || [], contract_examples: p.contract_examples || [], social_value: p.social_value || '' };

    // Show a small note that details were pre-filled
    var note = document.getElementById('prefill-note');
    if (!note) {
      var emailField = document.getElementById('f-email');
      if (emailField && emailField.parentNode) {
        note = document.createElement('div');
        note.id = 'prefill-note';
        note.style.cssText = 'margin-top:10px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;padding:9px 13px;font-size:0.78rem;color:#1e40af;';
        note.innerHTML = '✓ We filled in your company details from your profile. Check them over, then continue.';
        emailField.parentNode.appendChild(note);
      }
    }
  }

  async function loadSavedProfile(sess) {
    var sb = sharedSb();
    if (!sb || !sess || !sess.userId) throw new Error('Profile unavailable');
    var r = await sb.from('company_profiles').select('*').eq('user_id', sess.userId).maybeSingle();
    if (r.error) throw new Error('Profile could not be loaded');
    return r.data || null;
  }

  function showMemberDashboard(email, memRes, profile) {
    // Mirror tender details onto the member state header
    var t1 = document.getElementById('tender-title-member');
    var t2 = document.getElementById('tender-title');
    if (t1 && t2) t1.innerHTML = t2.innerHTML;
    ['org','value','deadline'].forEach(function(f) {
      var src = document.getElementById('tender-' + f);
      var dst = document.getElementById('tender-' + f + '-member');
      if (src && dst) dst.innerHTML = src.innerHTML;
    });

    var deadlineBox = document.getElementById('member-portal-deadlines');
    if (deadlineBox && tenderData) {
      var p = tenderData.submission_portal || {};
      var local = function(v){ return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v||'') ? v.slice(8,10)+'/'+v.slice(5,7)+'/'+v.slice(0,4)+' at '+v.slice(11)+' UK time' : ''; };
      deadlineBox.textContent = 'Register and express interest using your own portal account before any applicable deadline. ' +
        'Expression of interest: ' + (local(p.interest_deadline)||'check buyer portal') + '. Submission: ' + (tenderData.tender_stages!=null?'see the stage dates below':local(p.submission_deadline)||tenderData.deadline||'check buyer portal') + '. Check the latest clarifications before submission.';
      if (p.url) { var a = document.createElement('a'); a.href=p.url; a.target='_blank'; a.rel='noopener'; a.textContent=' Open procurement portal or notice'; deadlineBox.appendChild(a); }
    }
    // Membership status card. Shows the plan: Access / Pro / Gold.
    var planLabel = document.getElementById('member-plan-label');
    var renewsLabel = document.getElementById('member-renews-label');
    var planV = memRes.plan || null;
    var planCap = planV ? (planV.charAt(0).toUpperCase() + planV.slice(1)) : '';
    var coinStyle = planV === 'gold'
      ? { grad:'radial-gradient(circle at 34% 28%,#f8ebb4,#d8b038)', fg:'#5f4c0e' }
      : { grad:'radial-gradient(circle at 34% 28%,#d6f3f8,#00c9e0)', fg:'#04303a' };
    if (planLabel) {
      planLabel.textContent = planV ? (planCap + ' membership') : 'Cana membership';
    }
    var tierCoin = document.getElementById('member-tier-coin');
    if (tierCoin) {
      tierCoin.textContent = planV ? planCap.charAt(0) : 'C';
      tierCoin.style.background = coinStyle.grad;
      tierCoin.style.color = coinStyle.fg;
      tierCoin.style.boxShadow = 'inset 0 0 0 1.5px rgba(255,255,255,.55), 0 1px 2px rgba(0,0,0,.25)';
    }
    if (renewsLabel && memRes.current_period_end) {
      var d = new Date(memRes.current_period_end);
      renewsLabel.textContent = 'Renews ' + d.toLocaleDateString('en-GB', { day:'numeric', month:'long', year:'numeric' });
    }

    // Company profile summary
    var nameEl = document.getElementById('member-company-name');
    var linesEl = document.getElementById('member-profile-lines');
    var cpData = {};
    try { cpData = (typeof profile.ch_data === 'string' ? JSON.parse(profile.ch_data) : profile.ch_data) || {}; } catch(e) {}
    var companyName = profile.company_name || cpData.company_name || 'Your company';
    if (nameEl) nameEl.textContent = companyName;
    if (linesEl) {
      var lines = [];
      if (profile.sector) lines.push('Bidding as: ' + profile.sector);
      if (profile.cqc_status) lines.push('CQC: ' + profile.cqc_status);
      if (profile.services) lines.push('Services: ' + profile.services.substring(0, 80) + (profile.services.length > 80 ? '...' : ''));
      if (profile.regions) lines.push('Regions: ' + profile.regions);
      if (profile.total_staff || profile.staff_count) lines.push('Staff: ' + (profile.total_staff || profile.staff_count));
      linesEl.innerHTML = lines.map(function(l){ return '<div>' + l + '</div>'; }).join('');
    }

    // Store profile for generation
    window._memberProfile = profile;
    window._memberEmail = email;

    renderMemberLots();
    renderMemberStages();
    showState('member');
    // Show how many included reviews are left this year, and set the free/paid
    // behaviour of the review options.
    window.onCanaTierChange = updateMemberGenerateUI;
    renderMemberAllowance();
  }

  // Fetch the member's included-review allowance (shared across their company,
  // per calendar year) and set each review option to show either "N included"
  // or its price. On any failure the options keep their default prices.
  async function renderMemberAllowance() {
    window._reviewRemaining = window._reviewRemaining || { response: 0, full: 0 };
    var respRight = document.getElementById('opt-response-right');
    var respNote  = document.getElementById('opt-response-note');
    var fullRight = document.getElementById('opt-full-right');
    var fullNote  = document.getElementById('opt-full-note');
    var fullDesc  = document.getElementById('opt-full-desc');
    try {
      var token = window._authToken || '';
      if (!token) {
        try {
          var raw = JSON.parse(localStorage.getItem('sb-igpjfpncfuawikoyzfcd-auth-token') || '{}');
          token = raw.access_token || (raw.currentSession && raw.currentSession.access_token) || '';
        } catch (e) {}
      }
      var res = await fetch('/.netlify/functions/review-allowance', { headers: { Authorization: 'Bearer ' + token } });
      if (!res.ok) { updateMemberGenerateUI(window._canaTier || 'none'); return; }
      var a = await res.json();
      var r = (a.response && a.response.remaining) || 0;
      var rLimit = (a.response && a.response.limit) || 0;
      var f = (a.full && a.full.remaining) || 0;
      var fLimit = (a.full && a.full.limit) || 0;
      var sharedTag = a.shared ? ', shared across your team' : '';
      window._reviewRemaining = { response: r, full: f };

      if (respRight) {
        respRight.textContent = r > 0 ? (r + ' included') : '£250';
        respRight.style.color = r > 0 ? 'var(--teal-dk)' : '';
      }
      if (respNote) respNote.textContent = r > 0
        ? (r + ' of ' + rLimit + ' included this year' + sharedTag + ' · 48-hour turnaround')
        : 'Your included response reviews are used for this year · £250, 48-hour turnaround';

      if (fullRight) {
        fullRight.textContent = f > 0 ? (f + ' included') : '£750';
        fullRight.style.color = f > 0 ? 'var(--teal-dk)' : '';
      }
      // An included full review is a comprehensive review only; completion of the
      // PSQ and documents stays the paid £750 service.
      if (fullDesc) fullDesc.textContent = f > 0
        ? 'A bid specialist comprehensively reviews your PSQ and tender responses against the scoring criteria.'
        : 'Comprehensive review of your tender responses, PSQ drafts and supporting documentation. Pricing, declarations and submission remain your responsibility.';
      if (fullNote) fullNote.textContent = f > 0
        ? (f + ' of ' + fLimit + ' included this year' + sharedTag)
        : 'Your included full tender review is used for this year · £750';
    } catch (e) { /* leave defaults (prices) on any error */ }
    updateMemberGenerateUI(window._canaTier || 'none');
  }

  // Keep the Generate button + footer honest about whether the selected review
  // is included (free) or, once the yearly allowance is used up, will be put on
  // the member's Business Account and invoiced.
  function updateMemberGenerateUI(tier) {
    var note = document.getElementById('member-generate-note');
    var btn = document.getElementById('member-generate-btn');
    var includedType = tier === 'review' ? 'response' : (tier === 'review_docs' ? 'full' : null);
    var rem = window._reviewRemaining || {};
    var isIncluded = includedType && (rem[includedType] || 0) > 0;
    var price = tier === 'review_docs' ? '750' : '250';
    if (!includedType || isIncluded) {
      if (note) note.textContent = 'Included in your Cana membership. No additional payment required.';
      if (btn) btn.textContent = 'Generate my tender';
    } else {
      var label = tier === 'review_docs' ? 'full tender review' : 'response reviews';
      if (note) note.textContent = 'You have used your included ' + label + ' this year. Pay £' + price + ' for this additional review through secure checkout.';
      if (btn) btn.textContent = 'Continue to review checkout';
    }
  }
  window.updateMemberGenerateUI = updateMemberGenerateUI;

  // Build companyDetails from saved profile, used by both SQ and generation
  function memberCompanyDetails() {
    var p = window._memberProfile || {};
    var cpData = p.ch_data ? (typeof p.ch_data === 'string' ? JSON.parse(p.ch_data) : p.ch_data) : {};
    return {
      name: p.company_name || cpData.company_name || '',
      founded: p.founded_year || p.year_founded || '',
      staff: p.total_staff || p.staff_count || '',
      cqc: p.cqc_status || '',
      services: p.services || '',
      regions: p.regions || '',
      experience: p.experience || '',
      achievements: p.achievements || '',
      policies: p.policies || '',
      accreditations: p.accreditations || '',
      kpis: p.kpis || '',
      social_value: p.social_value || '',
      key_people: p.key_people || [],
      contract_examples: p.contract_examples || [],
      email: window._memberEmail || ''
    };
  }

  // ── Multi-lot support (customer side) ──
  function escLot(s){ return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function tenderLots(){ return (tenderData && Array.isArray(tenderData.lots)) ? tenderData.lots.filter(function(l){return l&&l.name;}) : []; }
  function renderMemberLots() {
    var wrap = document.getElementById('member-lots'); if (!wrap) return;
    var lots = tenderLots();
    if (!lots.length) { wrap.style.display = 'none'; wrap.innerHTML = ''; return; }
    wrap.style.display = 'block';
    wrap.innerHTML =
      '<div style="font-size:0.85rem;font-weight:600;color:#0B1929;margin-bottom:8px;">This tender has ' + lots.length + ' lots. Choose which to bid for, Cana writes a tailored response for each.</div>' +
      lots.map(function(l){
        return '<label style="display:flex;align-items:center;gap:10px;border:1.5px solid #e6e9ef;border-radius:10px;padding:10px 12px;margin-bottom:6px;cursor:pointer;">' +
          '<input type="checkbox" class="member-lot-cb" data-name="' + escLot(l.name) + '" data-ref="' + escLot(l.ref) + '" style="width:16px;height:16px;flex-shrink:0;accent-color:#0B1929;">' +
          '<span style="font-size:0.85rem;color:#0B1929;">' + escLot(l.name) + (l.ref ? ' <span style="color:#8b93a1;">· ' + escLot(l.ref) + '</span>' : '') + '</span></label>';
      }).join('');
    var btn = document.getElementById('member-generate-btn');
    if (btn) btn.textContent = 'Generate my lot responses';
  }
  function getSelectedLots() {
    return Array.from(document.querySelectorAll('.member-lot-cb:checked')).map(function(cb){
      return { name: cb.getAttribute('data-name'), ref: cb.getAttribute('data-ref') };
    });
  }
  window.renderMemberLots = renderMemberLots;

  // A member generating for a multi-lot tender: one tailored response per lot,
  // each emailed as it is ready. Base bids are included, so no payment.
  async function memberGenerateLots(stageId) {
    var selected = getSelectedLots();
    if (!selected.length) { alert('Please pick at least one lot to bid for.'); return; }
    var companyDetails = memberCompanyDetails();
    window._companyDetails = companyDetails; window._isMember = true;
    setStep(5); showState('loading');
    var h = document.querySelector('#state-loading .loading-state h3'); if (h) h.textContent = 'Cana is writing your ' + selected.length + ' lot response' + (selected.length > 1 ? 's' : '');
    var p = document.querySelector('#state-loading .loading-state p');  if (p) p.textContent  = 'Each lot is written separately, they will email through as they finish.';
    var sp = document.querySelector('#state-loading .loading-state .loading-spinner'); if (sp) sp.style.display = '';
    var ok = 0; var errors=[];
    for (var i = 0; i < selected.length; i++) {
      var lot = selected[i];
      try {
        var res = await fetch('/.netlify/functions/member-start', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tenderId: tenderId, stageId:stageId||null, includeSq: false, companyDetails: companyDetails, accessToken: window._authToken || '', wantsReview: false, lotName:lot.name, lotRef:lot.ref, requestId:crypto.randomUUID(), engagementVersion:"draft-engagement-2027-01-01" })
        });
        var data = await res.json();
        if (!res.ok || !data.member) throw new Error(data.error || 'Membership could not be verified');
        ok++;
      } catch (e) { errors.push(lot.name+': '+e.message); console.error('Lot start failed:', e.message); }
    }
    if (h) h.textContent = ok ? 'You are all set' : 'Something went wrong';
    if (p) p.textContent = ok
      ? ('Cana is writing ' + ok + ' lot response' + (ok > 1 ? 's' : '') + '. Each will be emailed to ' + (companyDetails.email || 'you') + ' as it is ready.')
      : 'We could not start the lot responses. Please try again or contact hello@getcana.co.uk';
    if(errors.length&&p)p.textContent+=' '+errors.join(' | ');
    if (sp) sp.style.display = 'none';
  }

  window.memberGenerate = function() {
    if(tenderData?.tender_stages!=null){renderMemberStages();return;}
    // Multi-lot tender: use the lot picker flow instead of the single SQ flow.
    if (tenderLots().length) { return memberGenerateLots(); }
    // Store company details + CH data from the saved profile so the SQ
    // preview renders exactly as it does in the normal flow
    window._companyDetails = memberCompanyDetails();
    var prof = window._memberProfile || {};
    try {
      window._chData = prof.ch_data ? (typeof prof.ch_data === 'string' ? JSON.parse(prof.ch_data) : prof.ch_data) : {};
    } catch(e) { window._chData = {}; }
    window._isMember = true;
    setStep(2);
    showState('sq');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    // This is what fills the SQ preview, the CH path calls it, members must too
    if (typeof populateSqStep === 'function') {
      populateSqStep().catch(function(e){ console.warn('SQ populate warning:', e.message); });
    }
  };

  // Kick off the background generation for a member job and poll for it.
  async function startMemberGeneration(data) {
    showProcessingScreen(data.jobId, data.email);
    pollJobStatus(data.jobId);
  }

  window.memberStartGeneration = async function(stageId) {
    var btn = document.getElementById('sq-confirm-btn');
    if (window._canaStarting) return;
    window._canaStarting=true;
    if (btn) btn.disabled=true;
    try {
      var companyDetails = window._companyDetails || memberCompanyDetails();
      var tier = window._canaTier || 'none';
      var type = tier === 'review' ? 'response' : (tier === 'review_docs' ? 'full' : null);
      var storageKey='cana-review-request:'+tenderId+':'+(stageId?stageId+':':'')+(type||'none');
      var requestRef=sessionStorage.getItem(storageKey)||crypto.randomUUID();
      sessionStorage.setItem(storageKey,requestRef);
      var request = {tenderId,stageId:stageId||null,companyDetails,includedReview:type,requestId:requestRef,engagementVersion:"draft-engagement-2027-01-01"};
      async function submit() {
        var r=await fetch('/.netlify/functions/member-start',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(window._authToken||'')},body:JSON.stringify(request)});
        return {status:r.status,ok:r.ok,data:await r.json()};
      }
      var r=await submit();
      if (r.status===402 && r.data.paymentRequired) {
        if (!r.data.paymentAvailable) { alert(r.data.error); if(btn)btn.disabled=false; window._canaStarting=false; return; }
        var amount='£'+(r.data.checkoutAmount/100).toFixed(2);
        if (!confirm('Your included allowance has been used. Continue to Stripe to pay '+amount+(r.data.checkoutAmount===100?' (test payment)':'')+' for this additional review?')) { if(btn)btn.disabled=false; window._canaStarting=false; return; }
        request.confirmPaid=true;
        r=await submit();
      }
      if(r.ok && r.data.checkoutUrl) { location.assign(r.data.checkoutUrl); return; }
      if(!r.ok || !r.data.member) throw new Error(r.data.error||'Could not start your tender');
      sessionStorage.removeItem(storageKey);
      await startMemberGeneration(r.data);
    } catch(e) { alert(e.message); if(btn)btn.disabled=false; window._canaStarting=false; }
  };

  function formatStageDate(value){
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return 'Not confirmed';
    // The stored value is UK wall-clock time: format it without timezone conversion.
    var date=new Date(value+':00Z');
    if(Number.isNaN(date.getTime())||date.toISOString().slice(0,16)!==value)return 'Not confirmed';
    return date.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})+', '+value.slice(11);
  }

  function renderMemberStages(){
    var stages=tenderData?.tender_stages;
    if(stages==null)return;
    var panel=document.getElementById('member-stages'), legacy=document.getElementById('member-generate-btn'), reviews=document.getElementById('member-review-options');
    if(!panel)return;
    legacy.style.display='none';panel.style.display='block';panel.innerHTML='';
    if(tenderLots().length&&reviews)reviews.style.display='none';
    for(var stage of stages){
      var card=document.createElement('div');card.style.cssText='border:1px solid #dbe2e8;border-radius:10px;padding:14px;margin-bottom:10px';
      var name=document.createElement('strong');name.textContent=stage.label;
      var dates=document.createElement('p');dates.style.cssText='font-size:.8rem;color:#64748b;margin:8px 0';
      dates.textContent='Opens: '+formatStageDate(stage.opens)+' | Closes: '+formatStageDate(stage.closes)+' (UK time)';
      var btn=document.createElement('button');btn.className='generate-btn';btn.style.cssText='margin-top:8px;width:100%;';btn.disabled=stage.state!=='open';
      btn.textContent=stage.state==='open'?(stage.id==='stage1'?'Generate Stage 1':'Generate Stage 2'):(stage.state==='upcoming'?'Opens soon':stage.state==='closed'?'Stage closed':'Not available yet');
      btn.onclick=(()=>{var id=stage.id;return async ()=>{if(window._stageStarting)return;window._stageStarting=true;btn.disabled=true;try{if(tenderLots().length)await memberGenerateLots(id);else await window.memberStartGeneration(id);}finally{window._stageStarting=false;btn.disabled=false;}};})();
      card.append(name,dates,btn);panel.appendChild(card);
    }
    var note=document.createElement('p');note.style.cssText='font-size:.8rem;color:#64748b';note.textContent='Generate the stage you are eligible to enter. Check your invitation and deadlines with the buyer. Cana does not track qualification.';panel.appendChild(note);
  }

  // Opens Stripe's on-page checkout in an overlay (customer stays on
  // getcana.co.uk). Returns true if it opened. Needs window.STRIPE_PK + Stripe.js.
  var _stripeClient = null, _embeddedCo = null;
  window.openEmbeddedCheckout = async function (clientSecret, title) {
    if (!window.STRIPE_PK || typeof Stripe === 'undefined') return false;
    var t = document.getElementById('pay-overlay-title'); if (t && title) t.textContent = title;
    var mount = document.getElementById('checkout-mount'); if (mount) mount.innerHTML = '';
    var ov = document.getElementById('pay-overlay'); if (ov) ov.style.display = 'block';
    try {
      if (!_stripeClient) _stripeClient = Stripe(window.STRIPE_PK);
      _embeddedCo = await _stripeClient.initEmbeddedCheckout({ clientSecret: clientSecret });
      _embeddedCo.mount('#checkout-mount');
      return true;
    } catch (e) {
      window.closeEmbeddedCheckout();
      alert('Could not open payment: ' + e.message);
      return false;
    }
  };
  window.closeEmbeddedCheckout = function () {
    try { if (_embeddedCo) { _embeddedCo.destroy(); _embeddedCo = null; } } catch (e) {}
    var ov = document.getElementById('pay-overlay'); if (ov) ov.style.display = 'none';
  };

  // ── ONE shared Supabase client for the whole page (kills the
  //    'Multiple GoTrueClient instances' warning and repeated setup cost) ──
  function sharedSb() {
    if (window._sbShared) return window._sbShared;
    if (!window.supabase) return null;
    window._sbShared = window.supabase.createClient(
      'https://igpjfpncfuawikoyzfcd.supabase.co',
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlncGpmcG5jZnVhd2lrb3l6ZmNkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA1OTE5NDEsImV4cCI6MjA5NjE2Nzk0MX0.7s3EEk5pJzwJm8jrY4c6XNN2hga2LB1AEWb_vsxNakA'
    );
    return window._sbShared;
  }

  // Session fetched once per page, cached promise reused everywhere
  function getAuthSession() {
    if (window._sessPromise) return window._sessPromise;
    window._sessPromise = (async function() {
      try {
        var sb = sharedSb();
        if (!sb) return null;
        var sess = await sb.auth.getSession();
        if (sess.data && sess.data.session) {
          window._sessEmail = (sess.data.session.user.email || '').toLowerCase();
          return { email: window._sessEmail, token: sess.data.session.access_token, userId: sess.data.session.user.id };
        }
      } catch (e) {}
      return null;
    })();
    return window._sessPromise;
  }

  // Live check as the person leaves the email field.
  // Member + signed in with that email  -> green badge, bypass armed.
  // Member but NOT signed in as them    -> amber prompt to sign in. No access.
  function renderEmailBadge(badge, state, email) {
    if (!badge || !state) return;
    var signedInAs = window._sessEmail && window._sessEmail === email;
    if (state.member && state.verified) {
      badge.style.background = '#f0fdf4'; badge.style.borderColor = '#bbf7d0'; badge.style.color = '#166534';
      badge.innerHTML = '✓ Cana Membership recognised, unlimited bidding active. No payment step for you.';
      badge.style.display = 'block';
    } else if (state.member && !state.verified) {
      badge.style.background = '#fffbeb'; badge.style.borderColor = '#fde68a'; badge.style.color = '#92400e';
      badge.innerHTML = 'This email has a Cana Membership. <a href="/login.html" target="_blank" style="color:#92400e;font-weight:700;">Sign in</a> to unlock unlimited bidding, then <a href="#" onclick="canaEmailCheck(document.getElementById(\'f-email\').value); return false;" style="color:#92400e;font-weight:700;">check again</a>.';
      badge.style.display = 'block';
    } else if (signedInAs) {
      badge.style.background = '#eff6ff'; badge.style.borderColor = '#bfdbfe'; badge.style.color = '#1e40af';
      badge.innerHTML = '✓ Signed in as ' + email + '. Your details are saved for this bid.';
      badge.style.display = 'block';
    } else if (state.has_account) {
      badge.style.background = '#eff6ff'; badge.style.borderColor = '#bfdbfe'; badge.style.color = '#1e40af';
      badge.innerHTML = 'You have a Cana account. <a href="/login.html" target="_blank" style="color:#1e40af;font-weight:700;">Sign in</a> to use your saved details, then <a href="#" onclick="canaEmailCheck(document.getElementById(\'f-email\').value); return false;" style="color:#1e40af;font-weight:700;">check again</a>.';
      badge.style.display = 'block';
    }
  }

  window.canaEmailCheck = function(val) {
    var badge = document.getElementById('member-badge');
    if (badge) badge.style.display = 'none';
    var email = (val || '').trim().toLowerCase();
    if (!email || email.indexOf('@') < 1) return;

    // Instant, no server call: if you're signed in as this email, greet now
    if (window._sessEmail && window._sessEmail === email) {
      renderEmailBadge(badge, { member: false, verified: false, has_account: true, signedIn: true }, email);
    }

    // Instant: if we already have this email cached, render immediately
    try {
      var cachedRaw = sessionStorage.getItem('cana_member_' + email);
      if (cachedRaw) {
        var cd = JSON.parse(cachedRaw);
        if (Date.now() - cd.ts < 10 * 60 * 1000) {
          var sInAs = window._sessEmail && window._sessEmail === email;
          renderEmailBadge(badge, { member: cd.member, verified: sInAs && cd.member, has_account: cd.has_account }, email);
        }
      }
    } catch(e) {}

    checkMembership(email).then(function(state) {
      renderEmailBadge(badge, state, email);
    });
  };

  // ── Membership: unlimited only for a signed-in account that owns the email ──
  async function checkMembership(email) {
    var sess=await getAuthSession();
    if(!sess || !email || sess.email!==email.toLowerCase())return {member:false,verified:false};
    try {
      var res=await fetch('/.netlify/functions/check-membership',{headers:{Authorization:'Bearer '+sess.token}});
      if(!res.ok)return {member:false,verified:false,unauthorised:res.status===401,unavailable:res.status!==401};
      var d=await res.json();window._memberMeta=d;window._authToken=sess.token;window._isMember=!!d.member;
      if(d.member&&typeof window.applyMemberPaywall==='function')window.applyMemberPaywall();
      return {...d,verified:!!d.member};
    }catch(e){return {member:false,verified:false,unavailable:true};}
  }

  window.applyMemberPaywall = function() {
    if (!window._isMember) return;
    var btn = document.getElementById('paywall-btn');
    if (btn) {
      btn.textContent = 'Generate now, included in your membership';
      // Route through the standard member flow (SQ step -> memberStartGeneration),
      // which handles the included allowance and on-account billing. No Stripe.
      btn.onclick = function (e) { if (e && e.preventDefault) e.preventDefault(); window.memberGenerate(); };
    }
    var amt = document.querySelector('.paywall-price-amount');
    var lbl = document.querySelector('.paywall-price-label');
    if (amt) amt.textContent = 'Included';
    if (lbl) lbl.textContent = 'with your Cana Membership';
  };

  // CH lookup functions
  var _chSearchTimer = null;

  function canaChSearch(val) {
    clearTimeout(_chSearchTimer);
    var dropdown = document.getElementById('ch-dropdown-cana');
    if (!val || val.trim().length < 2) { dropdown.style.display = 'none'; return; }
    dropdown.style.display = 'block';
    dropdown.innerHTML = '<div style="padding:12px 16px;font-size:0.83rem;color:#9ca3af;">Searching...</div>';
    _chSearchTimer = setTimeout(function(){ runCanaChSearch(val.trim()); }, 350);
  }

  async function runCanaChSearch(query) {
    var dropdown = document.getElementById('ch-dropdown-cana');
    try {
      var res = await fetch('/.netlify/functions/companies-house-lookup', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ query: query })
      });
      var data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error);
      var results = data.results || [];
      if (!results.length) {
        dropdown.innerHTML = '<div style="padding:12px 16px;font-size:0.83rem;color:#9ca3af;">No companies found, try a different name or number</div>';
        return;
      }
      dropdown.innerHTML = results.map(function(c, i) {
        var addr = c.registered_address || '';
        var status = c.company_status || '';
        var statusColor = status === 'active' ? '#166534' : '#9ca3af';
        return '<div onclick="selectCanaChResult(' + i + ')" data-idx="' + i + '"' +
          ' style="padding:10px 16px;cursor:pointer;border-bottom:1px solid #f3f4f6;transition:background 0.15s;"' +
          ' class="ch-result-item">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
            '<div style="font-weight:600;font-size:0.88rem;color:#0B1929;">' + escapeHtml(c.company_name) + '</div>' +
            '<span style="font-size:0.7rem;font-weight:700;color:' + statusColor + ';flex-shrink:0;">' + status + '</span>' +
          '</div>' +
          '<div style="font-size:0.75rem;color:#6b7280;margin-top:2px;">' + escapeHtml(c.company_number) + (addr ? ' · ' + escapeHtml(addr.substring(0,50)) : '') + '</div>' +
          '</div>';
      }).join('');
      window._chSearchResults = results;
    } catch(e) {
      dropdown.innerHTML = '<div style="padding:12px 16px;font-size:0.83rem;color:#c53030;">Search failed, try again</div>';
    }
  }

  function selectCanaChResult(idx) {
    var result = window._chSearchResults && window._chSearchResults[idx];
    if (!result) return;
    closeCanaChDropdown();
    document.getElementById('ch-search-cana').value = result.company_name;
    // Now fetch full details by company number
    canaChLookupByNumber(result.company_number);
  }

  function closeCanaChDropdown() {
    var d = document.getElementById('ch-dropdown-cana');
    if (d) d.style.display = 'none';
  }

  function escapeHtml(str) {
    return String(str||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }

  async function canaChLookupByNumber(num) {
    var errEl = document.getElementById('ch-error-cana');
    errEl.style.display = 'none';
    var input = document.getElementById('ch-search-cana');
    if (input) { input.disabled = true; }
    try {
      var res = await fetch('/.netlify/functions/companies-house-lookup', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ companyNumber: num })
      });
      var data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || 'Not found');
      window._chData = data;
      showCanaChResult(data);
    } catch(err) {
      errEl.textContent = err.message || 'Could not find company. Try again.';
      errEl.style.display = 'block';
    }
    if (input) input.disabled = false;
  }

  // Keep canaChLookup as alias for direct number entry
  async function canaChLookup() {
    var input = document.getElementById('ch-search-cana');
    var val = input ? input.value.trim() : '';
    if (!val) return;
    // If it looks like a company number, look up directly
    if (/^[0-9A-Z]{6,8}$/.test(val.replace(/\s/g,''))) {
      canaChLookupByNumber(val.replace(/\s/g,''));
    } else {
      runCanaChSearch(val);
    }
  }

  function showCanaChResult(data) {
    document.getElementById('ch-result-name-cana').textContent = data.company_name;
    document.getElementById('ch-result-status-cana').textContent =
      '● ' + (data.company_status||'') + (data.date_of_creation ? ' · Inc. ' + data.date_of_creation.split('-')[0] : '');
    var fields = [
      { label:'Company number',   value: data.company_number },
      { label:'Registered address', value: data.registered_address },
      { label:'Type',             value: (data.company_type||'').replace(/-/g,' ') },
      { label:'Directors',        value: data.officers && data.officers.length ? data.officers[0].name : '-' }
    ];
    document.getElementById('ch-result-grid-cana').innerHTML = fields.map(function(f){
      return '<div style="background:#fff;border-radius:7px;padding:8px 10px;">' +
        '<div style="font-size:0.68rem;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:0.04em;margin-bottom:2px;">' + f.label + '</div>' +
        '<div style="font-size:0.82rem;font-weight:600;color:#166534;">' + escapeHtml(f.value||'-') + '</div>' +
        '</div>';
    }).join('');
    document.getElementById('ch-result-cana').style.display = 'block';
    document.getElementById('ch-continue-btn-cana').style.display = 'block';
  }


  async function canaChContinue() {
    try {
      var btn = document.getElementById('ch-continue-btn-cana');
      if (btn) btn.disabled = true;

      setStep(3);
      showState('sq');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      if (btn) { btn.disabled = false; btn.textContent = 'Next step'; }
      populateSqStep().catch(function(e){ console.warn('SQ populate warning:', e.message); });
    } catch(err) {
      console.error('canaChContinue error:', err.message);
      // Force show SQ anyway
      try { setStep(3); showState('sq'); } catch(e2) {}
    }

    // Save profile in background, fire and forget
    if (window.supabase && window._chData) {
      try {
        var sbClient = sharedSb();
        var sess = await sbClient.auth.getSession();
        if (sess.data && sess.data.session) {
          sbClient.from('company_profiles').upsert({
            user_id: sess.data.session.user.id,
            company_name: window._chData.company_name,
            company_number: window._chData.company_number,
            registered_address: window._chData.registered_address,
            ch_data: JSON.stringify(window._chData),
            updated_at: new Date().toISOString()
          }, { onConflict: 'user_id' }).then(function(){
            console.log('Profile saved silently');
          }).catch(function(e){ console.log('Profile save skipped:', e.message); });
        }
      } catch(e) { console.log('Profile save skipped:', e.message); }
    }
  }

  function canaChSkip() {
    window._chData = null;
    setStep(3);
    populateSqStep();
    showState('sq');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
