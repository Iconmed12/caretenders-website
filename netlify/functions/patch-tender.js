// Updates only the supplied fields on one tender. Replaces whole-object saves,
// which exceeded request limits once tenders carried extracted document text.

const { createClient } = require('@supabase/supabase-js');
const { requireAdmin, logAudit } = require('./_admin-auth');

const {validateStages}=require('./_tender-stages');
const { validLocal, safeUrl } = require('./_draft-delivery');

const ALLOWED_FIELDS = [
  'cana_docs', 'cana_questions', 'sq_data',
  'completion_docs', 'submission_portal', 'status', 'rejected_at', 'tender_stages'
];

exports.handler = async (event) => {
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };
  // Phase 1b ENFORCE: reject callers without a valid admin token.
  var _denied = await requireAdmin(event, 'patch-tender', cors);
  if (_denied) return _denied;
  await logAudit(event, 'patch-tender', (function(){ try { var b = JSON.parse(event.body); return { tenderId: b.tenderId, fields: b.fields && Object.keys(b.fields) }; } catch(e){ return null; } })());

  try {
    const { tenderId, fields } = JSON.parse(event.body);
    if (!tenderId || !fields) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Missing tenderId or fields' }) };

    const update = {};
    for (const k of Object.keys(fields)) {
      if (ALLOWED_FIELDS.includes(k)) update[k] = fields[k];
    }
    if (Object.prototype.hasOwnProperty.call(update, 'submission_portal') && update.submission_portal !== null) {
      const p = update.submission_portal;
      if (!p || typeof p !== 'object' || Array.isArray(p) || (p.url && !safeUrl(p.url)) || ['interest_deadline','submission_deadline'].some(k => p[k] && !validLocal(p[k]))) {
        return { statusCode: 400, headers: cors, body: JSON.stringify({error:'Use a valid HTTPS portal link and valid UK date/time values'}) };
      }
      update.submission_portal = {name:String(p.name||'').slice(0,160),url:safeUrl(p.url),interest_deadline:validLocal(p.interest_deadline),submission_deadline:validLocal(p.submission_deadline)};
    }
    if ('tender_stages' in update) {
      try {
        update.tender_stages=validateStages(update.tender_stages);
        // Overall date follows final stage, not the first stage.
        if(!update.tender_stages && ((Array.isArray(update.cana_questions)&&update.cana_questions.some(q=>q.stage==='stage1'||q.stage==='stage2'))||Object.values(update.cana_docs||{}).some(ds=>Array.isArray(ds)&&ds.some(d=>d.stage))))throw Error('Remove stage assignments from questions and documents before switching back to single-stage.');
        if(update.tender_stages) update.deadline=update.tender_stages[1].closes?.slice(0,10)||null;
      } catch(e){return {statusCode:400,headers:cors,body:JSON.stringify({error:e.message})};}
    }
    if (!Object.keys(update).length) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'No allowed fields supplied' }) };

    const supabase = createClient('https://igpjfpncfuawikoyzfcd.supabase.co', (process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY));
    const { error } = await supabase.from('tenders').update(update).eq('id', tenderId);
    if (error) return { statusCode: 500, headers: cors, body: JSON.stringify({ error: error.message }) };

    return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true }) };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};

