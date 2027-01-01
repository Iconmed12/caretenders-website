'use strict';
const crypto = require('node:crypto');
const {classifyQuestion, classifyAttachment} = require('./procontract-reader');
const allowedKinds = new Set(['psq', 'quality']);
const forbidden = /\b(pric(?:e|es|ing|ed)|rates?|tariff|costs?|fees?|charges?|discount|commercial|financial offer|form of tender|declaration|certif(?:y|ication)|attest|signature|signatory|legally binding|accept(?:ance)?|terms and conditions|submit|submission confirmation|exclusion grounds|conflict of interest)\b/i;
function fieldAllowed(field) {
  return field && allowedKinds.has(field.kind) && ['text','textarea','select'].includes(field.type) &&
    field.verifiedMapping === true && !field.legal && !field.pricing && !field.manual &&
    typeof field.label === 'string' && field.label.trim() && !forbidden.test(field.label+' '+(field.section || '')) && classifyQuestion(field)==='answer-candidate';
}
function answerFor(field, answer, orgId) {
  if (!fieldAllowed(field) || !answer || answer.orgId !== orgId || answer.fieldId !== field.id ||
      answer.prompt !== field.label || answer.verified !== true || !Array.isArray(answer.evidenceRefs) ||
      !answer.evidenceRefs.length || !answer.evidenceRefs.every(x=>typeof x==='string' && x.trim()) ||
      typeof answer.value !== 'string' || !answer.value.trim() || String(field.value ?? '').trim()) return null;
  if (field.type === 'select' && !field.options?.includes(answer.value)) return null;
  if (field.maxLength && answer.value.length > field.maxLength) return null;
  return {id:field.id, label:field.label, value:answer.value};
}
function documentAllowed(slot, doc, orgId, tenderId) {
  return slot?.verifiedMapping === true && ['supporting-evidence','completed-psq','completed-quality'].includes(slot.kind) &&
    !slot.legal && !slot.pricing && !forbidden.test(slot.label || '') && classifyQuestion({...slot,type:'attachment'})==='evidence-candidate' &&
    doc?.orgId === orgId && doc.tenderId === tenderId && doc.slotId === slot.id && doc.approved === true &&
    doc.kind === slot.kind && typeof doc.filename === 'string' && !forbidden.test(doc.filename) && classifyAttachment(doc.filename)!=='manual' &&
    Buffer.isBuffer(doc.bytes) && doc.bytes.length <= 20*1024*1024 &&
    doc.sha256 === crypto.createHash('sha256').update(doc.bytes).digest('hex') &&
    ['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document'].includes(doc.mime);
}
module.exports = {fieldAllowed, answerFor, documentAllowed};
