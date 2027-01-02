// Submission details only. Historical completion documents are not edited here.
var deliveryState = { portal: { name: '', url: '' } };

function loadSubmissionDetails(t) {
  deliveryState.portal = (t && t.submission_portal) ? Object.assign({ name: '', url: '' }, t.submission_portal) : { name: '', url: '' };
  var nameSel = document.getElementById('deliveryPortalName');
  var urlInp = document.getElementById('deliveryPortalUrl');
  if (nameSel) nameSel.value = deliveryState.portal.name || '';
  if (urlInp) urlInp.value = deliveryState.portal.url || '';
  var interest = document.getElementById('deliveryInterestDeadline');
  var submission = document.getElementById('deliverySubmissionDeadline');
  if (interest) interest.value = deliveryState.portal.interest_deadline || '';
  if (submission) submission.value = deliveryState.portal.submission_deadline || '';
}

async function saveSubmissionDetails() {
  var id = document.getElementById('canaTenderSelect') ? document.getElementById('canaTenderSelect').value : '';
  if (!id) { showToast('Please select a tender first', 'error'); return; }
  var t = allTenders.find(function(x) { return x.id === id; });
  if (!t) { showToast('Tender not found', 'error'); return; }

  var nameSel = document.getElementById('deliveryPortalName');
  var urlInp = document.getElementById('deliveryPortalUrl');
  deliveryState.portal.name = nameSel ? nameSel.value : '';
  deliveryState.portal.url = urlInp ? (urlInp.value || '').trim() : '';
  deliveryState.portal.interest_deadline = document.getElementById('deliveryInterestDeadline').value || '';
  deliveryState.portal.submission_deadline = document.getElementById('deliverySubmissionDeadline').value || '';

  if (deliveryState.portal.url && !/^https?:\/\//i.test(deliveryState.portal.url)) {
    deliveryState.portal.url = 'https://' + deliveryState.portal.url;
  }

  try {
    // Send only the submission portal fields, full tender objects exceed size limits on
    // tenders that already carry extracted document text.
    var res = await fetch(API + '/patch-tender', {
      method: 'POST',
      headers: adminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        tenderId: id,
        fields: {
          submission_portal: deliveryState.portal
        }
      })
    });
    var d = await res.json();
    if (!res.ok || d.error) throw new Error(d.error || 'Save failed');
    t.submission_portal = deliveryState.portal;
    showToast('Submission details saved', 'success');
    var savedEl = document.getElementById('deliverySaved');
    if (savedEl) { savedEl.style.display = 'inline'; setTimeout(function() { savedEl.style.display = 'none'; }, 2500); }
  } catch (e) {
    showToast('Save failed: ' + e.message, 'error');
  }
}

