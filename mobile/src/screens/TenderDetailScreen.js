import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, Modal, Linking } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { c } from '../theme';
import { valueCompact, daysUntil, fetchOngoing, jobState, fetchReviewAllowance, sectorMeta, sectorKeyOf } from '../api';
import { useAuth } from '../auth';
import { useSaved } from '../saved';
import { IconLink, IconBookmark } from '../icons';

const REVIEW_OPTIONS = [
  { key: 'full', title: 'Full tender review', body: 'A Cana expert reviews your whole bid.' },
  { key: 'response', title: 'Response review', body: 'An expert reviews a specific response or section.' },
];

const TABS = ['Overview', 'Requirements', 'Documents'];

// Format a deadline as a readable date, adding the time only when the record
// actually carries one (so a date-only deadline never shows a misleading 00:00).
function fmtDeadline(d) {
  if (!d) return null;
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return null;
  const date = dt.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const hasTime = dt.getHours() || dt.getMinutes();
  return hasTime ? date + ', ' + dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : date;
}

// Split a long description into readable paragraphs without changing its meaning.
function paragraphs(text) {
  return String(text || '').split(/\n{2,}|\r\n\r\n/).map((p) => p.trim()).filter(Boolean);
}

export default function TenderDetailScreen({ route, navigation }) {
  const tender = (route.params && route.params.tender) || {};
  // Only real, source-backed questions are shown. We never invent a question set.
  const questions = Array.isArray(tender.questions) ? tender.questions.filter(Boolean) : [];

  const { session } = useAuth();
  const token = (session && session.access_token) || '';
  const { isSaved, toggle } = useSaved();
  const saved = isSaved(tender);
  const [mine, setMine] = useState([]);
  const [allowance, setAllowance] = useState(null);
  const [review, setReview] = useState(null); // 'response' | 'full' | null
  const [showGen, setShowGen] = useState(false);
  const [checked, setChecked] = useState(false);
  const [stageId,setStageId]=useState(null);
  const [lot,setLot]=useState(null);
  const stages=Array.isArray(tender.tender_stages)?tender.tender_stages:null;
  const lots=Array.isArray(tender.lots)?tender.lots:[];
  const [tab, setTab] = useState('Overview');

  useFocusEffect(useCallback(() => {
    let alive = true;
    fetchOngoing(token)
      .then((jobs) => {
        if (!alive) return;
        setMine(jobs.filter((j) => j.tender_id === tender.id));
        setChecked(true);
      })
      .catch(() => { if (alive) { setMine([]); setChecked(true); } });
    fetchReviewAllowance(token).then((a) => { if (alive) setAllowance(a); });
    return () => { alive = false; };
  }, [token, tender.id]));

  const runningJob = mine.find((j) => ['running', 'queued'].includes(jobState(j)));
  const completedJob = mine.find((j) => jobState(j) === 'ready');

  function seeProgress() { navigation.getParent()?.navigate('Ongoing'); }
  function viewBid() { navigation.navigate('BidReady', { tender }); }
  function openGenerate(stage = null) { setStageId(typeof stage==='string'?stage:null);setLot(null);setReview(null);setShowGen(true); }
  function reviewCovered(type) {
    const box = type && allowance && allowance[type];
    return !!(box && box.limit > 0 && box.remaining > 0);
  }
  function confirmGenerate() {
    if(stages&&lots.length&&!lot)return;
    setShowGen(false);
    // Only included (free) reviews are available in the app. A review type with
    // none left this month cannot be selected, so a chosen type is always
    // covered. Paid top-ups are handled on the desktop account.
    const type = review;
    const covered = reviewCovered(type);
    navigation.navigate('Generating', {
      tender, stageId, lot,
      includedReview: covered ? type : null,
      requestedReview: null,
    });
  }

  const days = daysUntil(tender.deadline);
  const open = stages ? stages.some(s=>s.state==='open') : days != null && days >= 0;
  const urgent = open && days <= 7;
  const value = valueCompact(tender) || 'Not available';
  const portal = tender.submission_portal || {};
  const fmtLocal = (v) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v || '') ? v.slice(8,10)+'/'+v.slice(5,7)+'/'+v.slice(0,4)+' at '+v.slice(11)+' UK time' : '';
  const deadline = stages ? (stages.find(s=>s.state==='open')||stages.find(s=>s.state==='upcoming'))?.closes : fmtLocal(portal.submission_deadline) || fmtDeadline(tender.deadline);
  const authority = tender.org || tender.organisation || '';
  const region = tender.region || tender.location || '';
  const sector = sectorMeta(sectorKeyOf(tender));

  // Key information. Shown with the real value when present, or "Not available"
  // (honest, never fabricated).
  const ref = tender.reference || tender.ref || tender.notice_id || '';
  const procedure = tender.procedure || tender.procurement_procedure || '';
  const duration = tender.duration || tender.contract_duration || '';
  const clarify = fmtDeadline(tender.clarification_deadline || tender.clarification) || '';
  const noticeUrl = portal.url || tender.url || tender.notice_url || tender.source_url || tender.link || '';
  const keyInfo = [
    { label: 'Contract duration', value: duration },
    { label: 'Procurement procedure', value: procedure },
    { label: 'Tender reference', value: ref },
    { label: 'Closure of expressions of interest', value: fmtLocal(portal.interest_deadline) || 'Check buyer portal' },
    { label: 'Clarification deadline', value: clarify },
  ];

  const descParas = paragraphs(tender.description);

  return (
    <View style={s.wrap}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 30 }} showsVerticalScrollIndicator={false}>
        <View style={s.headRow}>
          <View style={{ flex: 1 }}>
            {!!sector && <Text style={s.eyebrow}>{sector.tag}</Text>}
            <Text style={s.title}>{tender.title}</Text>
          </View>
          <TouchableOpacity
            onPress={() => toggle(tender)}
            hitSlop={10}
            style={s.saveBtn}
            accessibilityRole="button"
            accessibilityLabel={saved ? 'Saved' : 'Save tender'}
          >
            <IconBookmark size={22} color={saved ? c.teal : c.muted2} fill={saved ? c.teal : 'none'} />
          </TouchableOpacity>
        </View>
        {!!authority && <Text style={s.authority}>{authority}</Text>}
        {!!region && <Text style={s.region}>{region}</Text>}

        {/* Compact contract panel */}
        <View style={s.panel}>
          <View style={s.panelRow}>
            <View style={s.panelCell}>
              <Text style={s.panelLabel}>Contract value</Text>
              <Text style={s.panelValue}>{value}</Text>
            </View>
            <View style={s.panelDivide} />
            <View style={s.panelCell}>
              <Text style={s.panelLabel}>Submission deadline</Text>
              <Text style={s.panelValue}>{(stages?fmtLocal(deadline):deadline) || 'Not available'}</Text>
            </View>
          </View>
          <View style={s.statusRow}>
            <View style={[s.dot, { backgroundColor: open ? c.good : c.muted2 }]} />
            <Text style={[s.statusText, urgent && { color: c.err }]}>
              {stages ? (open?'Stage open':'No stage currently open') : !open ? 'Closed' : days === 0 ? 'Closes today' : days + (days === 1 ? ' day remaining' : ' days remaining')}
            </Text>
          </View>
        </View>

        {/* Tabs */}
        <View style={s.tabs}>
          {TABS.map((tb) => (
            <TouchableOpacity key={tb} style={s.tab} activeOpacity={0.8} onPress={() => setTab(tb)}>
              <Text style={[s.tabText, tab === tb && s.tabTextOn]}>{tb}</Text>
              <View style={[s.tabBar, tab === tb && s.tabBarOn]} />
            </TouchableOpacity>
          ))}
        </View>

        {tab === 'Overview' && (
          <View>
            <Text style={s.secTitle}>Opportunity overview</Text>
            {descParas.length ? (
              descParas.map((p, i) => <Text key={i} style={s.para}>{p}</Text>)
            ) : (
              <Text style={s.muted}>No overview has been provided for this tender.</Text>
            )}

            <Text style={[s.secTitle, { marginTop: 22 }]}>Key information</Text>
            <View style={s.keyGroup}>
              {keyInfo.map((k, i) => (
                <View key={k.label} style={[s.keyRow, i > 0 && s.keyRowBorder]}>
                  <Text style={s.keyLabel}>{k.label}</Text>
                  <Text style={[s.keyVal, !k.value && s.keyValMuted]} numberOfLines={2}>{k.value || 'Not available'}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {tab === 'Requirements' && (
          <View>
            <Text style={s.secTitle}>Requirements</Text>
            {questions.length ? (
              questions.map((q, i) => (
                <View key={i} style={s.qRow}>
                  <View style={s.qNum}><Text style={s.qNumText}>{i + 1}</Text></View>
                  <Text style={s.qText}>{typeof q === 'string' ? q : q.title || q.question}</Text>
                </View>
              ))
            ) : (
              <Text style={s.muted}>
                Specific requirements and questions are confirmed from the tender documents when your bid is prepared.
              </Text>
            )}
          </View>
        )}

        {tab === 'Documents' && (
          <View>
            <Text style={s.secTitle}>Documents</Text>
            {noticeUrl ? (
              <TouchableOpacity style={s.docRow} activeOpacity={0.8} onPress={() => Linking.openURL(noticeUrl).catch(() => {})}>
                <View style={s.docIcon}><IconLink size={18} color={c.navy} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={s.docTitle}>Original procurement notice</Text>
                  <Text style={s.docSub}>Open on the contracting authority's portal</Text>
                </View>
              </TouchableOpacity>
            ) : null}
            <Text style={[s.muted, { marginTop: noticeUrl ? 12 : 0 }]}>
              Register and express interest through your own procurement portal account before any applicable deadline. Download the buyer’s official documents there. Cana emails draft responses only. Check clarifications before submitting.
            </Text>
          </View>
        )}
      </ScrollView>

      <View style={s.footer}>
        {stages ? (
          <View>
            {stages.map(stage=><View key={stage.id} style={{marginBottom:8}}>
              <Text style={s.ctaNote}>{stage.label} · {fmtLocal(stage.closes)||'Deadline not confirmed'}</Text>
              <TouchableOpacity disabled={stage.state!=='open'} style={[s.cta,stage.state!=='open'&&s.ctaQuiet]} onPress={()=>openGenerate(stage.id)}><Text style={[s.ctaText,stage.state!=='open'&&s.ctaQuietText]}>{stage.state==='open'?(stage.id==='stage1'?'Generate Stage 1':'Generate Stage 2'):stage.state==='closed'?'Stage closed':stage.state==='upcoming'?'Opens soon':'Not available yet'}</Text></TouchableOpacity>
            </View>)}
          </View>
        ) : !checked ? (
          <View style={[s.cta, s.ctaQuiet]}><ActivityIndicator color={c.teal} /></View>
        ) : runningJob ? (
          <>
            <TouchableOpacity style={[s.cta, s.ctaQuiet]} activeOpacity={0.85} onPress={seeProgress}>
              <Text style={[s.ctaText, s.ctaQuietText]}>See progress</Text>
            </TouchableOpacity>
            <Text style={s.ctaNote}>This tender is currently being generated. We will email you when it is ready.</Text>
          </>
        ) : completedJob ? (
          <>
            <View style={s.btnRow}>
              <TouchableOpacity style={[s.cta, s.ctaQuiet, s.half]} activeOpacity={0.85} onPress={viewBid}>
                <Text style={[s.ctaText, s.ctaQuietText]}>Open existing bid</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.cta, s.half]} activeOpacity={0.85} onPress={openGenerate}>
                <Text style={s.ctaText}>Generate a new draft</Text>
              </TouchableOpacity>
            </View>
            <Text style={s.ctaNote}>You already have a draft for this tender. Generating again creates a new draft and does not overwrite it.</Text>
          </>
        ) : (
          <TouchableOpacity style={s.cta} activeOpacity={0.85} onPress={openGenerate}>
            <Text style={s.ctaText}>Generate bid</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Confirm sheet: choose a review (or none), then confirm. Nothing runs
          until "Generate now". */}
      <Modal visible={showGen} transparent animationType="slide" onRequestClose={() => setShowGen(false)}>
        <View style={s.sheetOverlay}>
          <TouchableOpacity style={s.sheetBackdrop} activeOpacity={1} onPress={() => setShowGen(false)} />
          <View style={s.sheet}>
            <View style={s.sheetHandle} />
            <Text style={s.sheetTitle}>{stageId==='stage1'?'Generate Stage 1':stageId==='stage2'?'Generate Stage 2':'Generate bid'}</Text>
            {stages&&lots.length>0&&<View style={{marginBottom:12}}><Text style={s.sheetSub}>Select a lot</Text>{lots.map((l,i)=><TouchableOpacity key={i} onPress={()=>setLot(l)} style={[s.revRow,lot===l&&s.revRowOn]}><Text style={s.revTitle}>{l.name}</Text></TouchableOpacity>)}</View>}
            <Text style={s.sheetSub}>Add an expert review if you want one, then confirm.</Text>

            <ScrollView style={{ maxHeight: 320 }} showsVerticalScrollIndicator={false}>
              <TouchableOpacity style={[s.revRow, review === null && s.revRowOn]} activeOpacity={0.85} onPress={() => setReview(null)}>
                <View style={[s.radio, review === null && s.radioOn]} />
                <View style={{ flex: 1 }}>
                  <Text style={s.revTitle}>No review</Text>
                  <Text style={s.revBody}>Generate the bid on its own.</Text>
                </View>
              </TouchableOpacity>

              {REVIEW_OPTIONS.map((opt) => {
                const box = allowance && allowance[opt.key];
                const included = !!(box && box.limit > 0);
                const remaining = box ? box.remaining : 0;
                // Only free (included) reviews can be chosen in the app. Once the
                // monthly allowance is used up, the option is shown but locked,
                // with a pointer to top up on the desktop account.
                const available = included && remaining > 0;
                const selected = review === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[s.revRow, selected && s.revRowOn, !available && s.revRowOff]}
                    activeOpacity={available ? 0.85 : 1}
                    disabled={!available}
                    onPress={() => available && setReview(opt.key)}
                  >
                    <View style={[s.radio, selected && s.radioOn]} />
                    <View style={{ flex: 1 }}>
                      <View style={s.revHead}>
                        <Text style={[s.revTitle, !available && s.revTitleOff]}>{opt.title}</Text>
                        {available
                          ? <View style={s.revBadge}><Text style={s.revBadgeText}>{remaining} left this month</Text></View>
                          : <View style={s.revBadgeOff}><Text style={s.revBadgeOffText}>None left</Text></View>}
                      </View>
                      <Text style={s.revBody}>
                        {opt.body}{available ? '' : ' Used up this month. Add more from your desktop account.'}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <Text style={[s.revBody, {marginTop: 12}]}>By selecting Generate, you engage Cana Bids to prepare draft tender responses for your organisation. Your information is handled in accordance with our <Text style={{textDecorationLine:'underline'}} onPress={() => Linking.openURL('https://getcana.co.uk/privacy.html')}>Privacy Policy</Text>. You remain responsible for review, declarations, pricing and submission.</Text>
            <TouchableOpacity style={[s.cta, { marginTop: 14 }]} activeOpacity={0.85} disabled={!!(stages&&lots.length&&!lot)} onPress={confirmGenerate}>
              <Text style={s.ctaText}>Generate my draft</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.sheetCancel} activeOpacity={0.7} onPress={() => setShowGen(false)}>
              <Text style={s.sheetCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: c.white },
  headRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  saveBtn: { width: 40, height: 40, borderRadius: 11, borderWidth: 1, borderColor: c.line, backgroundColor: c.white, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  eyebrow: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6, color: c.teal },
  title: { fontSize: 23, fontWeight: '700', color: c.navy, lineHeight: 29, letterSpacing: -0.3, marginTop: 6 },
  authority: { fontSize: 14, color: c.ink, fontWeight: '600', marginTop: 8 },
  region: { fontSize: 13, color: c.muted, marginTop: 2 },

  panel: { borderWidth: 1, borderColor: c.line, borderRadius: 12, marginTop: 16, overflow: 'hidden' },
  panelRow: { flexDirection: 'row', alignItems: 'stretch' },
  panelCell: { flex: 1, padding: 14 },
  panelDivide: { width: 1, backgroundColor: c.line2 },
  panelLabel: { fontSize: 12, color: c.muted },
  panelValue: { fontSize: 16, fontWeight: '700', color: c.navy, marginTop: 4 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 14, paddingVertical: 11, borderTopWidth: 1, borderTopColor: c.line2, backgroundColor: c.bg },
  dot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { fontSize: 13, fontWeight: '600', color: c.good },

  tabs: { flexDirection: 'row', marginTop: 20, borderBottomWidth: 1, borderBottomColor: c.line },
  tab: { marginRight: 22, alignItems: 'center' },
  tabText: { fontSize: 14, fontWeight: '600', color: c.muted, paddingBottom: 10 },
  tabTextOn: { color: c.navy },
  tabBar: { height: 2, alignSelf: 'stretch', backgroundColor: 'transparent' },
  tabBarOn: { backgroundColor: c.teal },

  secTitle: { fontSize: 16, fontWeight: '700', color: c.navy, marginTop: 18, marginBottom: 10 },
  para: { fontSize: 14, color: c.ink, lineHeight: 21, marginBottom: 10 },
  muted: { fontSize: 14, color: c.muted, lineHeight: 21 },

  keyGroup: { borderWidth: 1, borderColor: c.line, borderRadius: 12, overflow: 'hidden' },
  keyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, paddingHorizontal: 14, paddingVertical: 13 },
  keyRowBorder: { borderTopWidth: 1, borderTopColor: c.line2 },
  keyLabel: { fontSize: 13.5, color: c.muted, flexShrink: 0 },
  keyVal: { fontSize: 13.5, color: c.navy, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  keyValMuted: { color: c.muted2, fontWeight: '500' },

  qRow: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.line2 },
  qNum: { width: 22, height: 22, borderRadius: 11, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center' },
  qNumText: { fontSize: 11, fontWeight: '700', color: c.muted },
  qText: { fontSize: 14.5, color: c.ink, flex: 1 },

  docRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 13 },
  docIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center' },
  docTitle: { fontSize: 14.5, fontWeight: '600', color: c.navy },
  docSub: { fontSize: 12.5, color: c.muted, marginTop: 2 },

  footer: { padding: 16, borderTopWidth: 1, borderTopColor: c.line2, backgroundColor: c.white },
  cta: { backgroundColor: c.brand, borderRadius: 10, paddingVertical: 15, alignItems: 'center' },
  ctaText: { fontSize: 15, fontWeight: '700', color: '#ffffff' },
  ctaQuiet: { backgroundColor: c.white, borderWidth: 1, borderColor: c.line },
  ctaQuietText: { color: c.navy },
  ctaNote: { fontSize: 11.5, color: c.muted2, textAlign: 'center', marginTop: 9, lineHeight: 16 },
  btnRow: { flexDirection: 'row', gap: 10 },
  half: { flex: 1 },

  revRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 14, marginBottom: 10 },
  revRowOn: { borderColor: c.teal, backgroundColor: '#F5FDFE' },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: '#C9D2DA', marginTop: 1 },
  radioOn: { borderColor: c.teal, borderWidth: 6 },
  revHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  revTitle: { fontSize: 15, fontWeight: '600', color: c.navy, flexShrink: 1 },
  revBody: { fontSize: 13, color: c.muted, marginTop: 3, lineHeight: 18 },
  revBadge: { backgroundColor: c.goodBg, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  revBadgeText: { fontSize: 10, fontWeight: '700', color: c.good },
  revRowOff: { opacity: 0.6 },
  revTitleOff: { color: c.muted },
  revBadgeOff: { backgroundColor: c.line, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  revBadgeOffText: { fontSize: 10, fontWeight: '700', color: c.muted },

  sheetOverlay: { flex: 1, justifyContent: 'flex-end' },
  sheetBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(11,29,48,0.5)' },
  sheet: { backgroundColor: c.white, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 18, paddingTop: 8, paddingBottom: 28 },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: c.line, alignSelf: 'center', marginBottom: 14 },
  sheetTitle: { fontSize: 19, fontWeight: '700', color: c.navy, letterSpacing: -0.3 },
  sheetSub: { fontSize: 13.5, color: c.muted, marginTop: 4, marginBottom: 14, lineHeight: 19 },
  sheetCancel: { paddingVertical: 12, alignItems: 'center', marginTop: 4 },
  sheetCancelText: { fontSize: 14, fontWeight: '600', color: c.muted },
});

