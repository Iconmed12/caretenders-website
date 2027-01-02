import React, { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { c } from '../theme';
import { useAuth } from '../auth';
import { startGeneration, fetchJobStatus, jobState, fetchOngoing, orderRef } from '../api';
import TopBar from '../components/TopBar';
import TenderCard from '../components/TenderCard';
import { IconMail } from '../icons';

// The streamlined timeline. These mirror the real phases the engine moves
// through; we never invent a stage the engine does not run.
const STEPS = [
  { title: 'Document analysis', body: 'Tender documents and requirements analysed.' },
  { title: 'Question extraction', body: 'Identifying questions and evaluation criteria.' },
  { title: 'Organisation profile', body: "Applying your organisation's information." },
  { title: 'Response generation', body: 'Preparing your Cana draft responses.' },
];

function initialsOf(user) {
  const meta = (user && user.user_metadata) || {};
  const first = meta.first_name || meta.firstName || '';
  const last = meta.last_name || meta.lastName || '';
  if (first) return (first.charAt(0) + (last.charAt(0) || '')).toUpperCase();
  return ((user && user.email) || '?').charAt(0).toUpperCase();
}

// Which step is currently running (steps before it are done). Derived from the
// real job status, so no stage is simulated.
function activeStepFor(phase, status) {
  if (phase === 'starting') return 0;
  const st = String(status).toLowerCase();
  if (st === 'pending' || st === 'queued') return 0;
  if (st === 'processing') return 1;
  return 3;
}

export default function GeneratingScreen({ route, navigation }) {
  const tender = (route.params && route.params.tender) || {};
  const stageId=route.params?.stageId||null;
  const lot=route.params?.lot||null;
  const includedReview = (route.params && route.params.includedReview) || null;
  const requestedReview = (route.params && route.params.requestedReview) || null;
  const { session } = useAuth();
  const user = (session && session.user) || {};
  const token = (session && session.access_token) || '';

  const [phase, setPhase] = useState('starting'); // starting | writing | failed
  const [status, setStatus] = useState('pending');
  const [ref, setRef] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const jobRef = useRef(null);
  const timerRef = useRef(null);

  const goBids = () => navigation.getParent()?.navigate('Ongoing');
  const goBrowse = () => navigation.getParent()?.navigate('Generate', { screen: 'Opportunities' });

  useEffect(() => {
    let alive = true;

    async function begin() {
      try {
        let mine = [];
        try {
          mine = (await fetchOngoing(token)).filter(
            (j) => j.tender_id === tender.id && (j.stage_id||null)===stageId && (j.lot_ref||null)===(lot?.ref||null) && ['running', 'queued'].includes(jobState(j))
          );
        } catch (lookupErr) {
          mine = [];
        }
        if (!alive) return;
        if (mine.length) {
          jobRef.current = mine[0].id;
          setRef(orderRef(mine[0]));
          setPhase('writing');
          poll();
          return;
        }

        const { jobId } = await startGeneration(tender, user, token, includedReview, stageId, lot);
        if (!alive) return;
        jobRef.current = jobId;
        setRef(orderRef(jobId));
        setPhase('writing');
        poll();
      } catch (e) {
        if (!alive) return;
        setPhase('failed');
        setErrorMsg(e.message || 'Could not start generation.');
      }
    }

    async function poll() {
      if (!alive || !jobRef.current) return;
      const st = await fetchJobStatus(jobRef.current);
      if (!alive) return;
      setStatus(st);
      const state = jobState({ status: st });
      if (state === 'ready') { navigation.replace('BidReady', { tender, requestedReview, ref: orderRef(jobRef.current) }); return; }
      if (state === 'failed') {
        setPhase('failed');
        setErrorMsg('The bid could not be completed. Please try again, or contact us.');
        return;
      }
      timerRef.current = setTimeout(poll, 5000);
    }

    begin();
    return () => { alive = false; if (timerRef.current) clearTimeout(timerRef.current); };
  }, []);

  if (phase === 'failed') {
    return (
      <View style={s.wrap}>
        <TopBar brand initials={initialsOf(user)} onBell={goBids} />
        <View style={[s.centre, { padding: 24 }]}>
          <View style={s.errCircle}><Text style={s.errMark}>!</Text></View>
          <Text style={s.errTitle}>Generation did not finish</Text>
          <Text style={s.errText}>{errorMsg}</Text>
          <TouchableOpacity style={s.retry} activeOpacity={0.85} onPress={() => navigation.goBack()}>
            <Text style={s.retryText}>Back to tender</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const active = activeStepFor(phase, status);
  const reviewNote = includedReview
    ? (includedReview === 'full' ? 'Full tender review' : 'Response review') + ' added. A Cana expert will check it before you submit.'
    : requestedReview
      ? (requestedReview === 'full' ? 'Full tender review' : 'Response review') + ' requested on your account. We will confirm the cost by email, then an expert gets started.'
      : null;

  return (
    <View style={s.wrap}>
      <TopBar
        brand
        initials={initialsOf(user)}
        onBell={goBids}
        onAvatar={() => navigation.getParent()?.navigate('Profile')}
      />

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 30 }} showsVerticalScrollIndicator={false}>
        {/* Navy status panel */}
        <View style={s.statusPanel}>
          <View style={s.statusTop}>
            <View style={s.statusEyebrowRow}>
              <ActivityIndicator size="small" color={c.teal} />
              <Text style={s.statusEyebrow}>GENERATION IN PROGRESS</Text>
            </View>
            {!!ref && <View style={s.refPill}><Text style={s.refText}>{ref}</Text></View>}
          </View>
          <Text style={s.statusTitle}>Preparing your bid.</Text>
          <Text style={s.statusBody}>Cana is analysing your tender documents and preparing your draft responses.</Text>
          <View style={s.stageRow}>
            <Text style={s.stageText}>Stage {Math.min(active + 1, STEPS.length)} of {STEPS.length}</Text>
            <Text style={s.stageText}>Processing</Text>
          </View>
        </View>

        <View style={{ marginTop: 12 }}>
          <TenderCard tender={tender} />
        </View>

        {/* Timeline */}
        <View style={s.card}>
          <Text style={s.cardTitle}>Generation progress</Text>
          {STEPS.map((step, i) => {
            const done = i < active;
            const isActive = i === active;
            const last = i === STEPS.length - 1;
            return (
              <View key={i} style={s.step}>
                <View style={s.stepCol}>
                  {done ? (
                    <View style={s.circleDone}><Text style={s.check}>✓</Text></View>
                  ) : isActive ? (
                    <View style={s.circleActive}><ActivityIndicator size="small" color={c.teal} /></View>
                  ) : (
                    <View style={s.circlePending} />
                  )}
                  {!last && <View style={[s.line, done && s.lineDone]} />}
                </View>
                <View style={s.stepText}>
                  <Text style={[s.stepTitle, !done && !isActive && s.stepTitleMuted]}>{step.title}</Text>
                  <Text style={s.stepBody}>{step.body}</Text>
                </View>
              </View>
            );
          })}
        </View>

        {!!reviewNote && (
          <View style={s.reviewNote}><Text style={s.reviewNoteText}>{reviewNote}</Text></View>
        )}

        {/* Single notice */}
        <View style={s.notice}>
          <IconMail size={18} color={c.navy} />
          <Text style={s.noticeText}>
            We will notify you by email when your bid draft is ready. You can continue using Cana or track its progress under My Bids.
          </Text>
        </View>

        {/* Two actions */}
        <TouchableOpacity style={s.cta} activeOpacity={0.85} onPress={goBids}>
          <Text style={s.ctaText}>Go to My Bids</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.ctaGhost} activeOpacity={0.7} onPress={goBrowse}>
          <Text style={s.ctaGhostText}>Continue browsing opportunities</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: c.bg },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  statusPanel: { backgroundColor: c.navy, borderRadius: 12, padding: 18 },
  statusTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  statusEyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  statusEyebrow: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8, color: c.teal },
  refPill: { backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  refText: { fontSize: 11.5, fontWeight: '700', color: '#fff', letterSpacing: 0.4 },
  statusTitle: { fontSize: 23, fontWeight: '700', color: '#fff', letterSpacing: -0.3, marginTop: 14 },
  statusBody: { fontSize: 13.5, color: 'rgba(255,255,255,0.72)', marginTop: 6, lineHeight: 19 },
  stageRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16 },
  stageText: { fontSize: 12.5, fontWeight: '600', color: 'rgba(255,255,255,0.85)' },

  card: { backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 16, marginTop: 12 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: c.navy, marginBottom: 4 },

  step: { flexDirection: 'row', gap: 13, marginTop: 10 },
  stepCol: { alignItems: 'center', width: 34 },
  circleDone: { width: 32, height: 32, borderRadius: 16, backgroundColor: c.teal, alignItems: 'center', justifyContent: 'center' },
  circleActive: { width: 32, height: 32, borderRadius: 16, backgroundColor: c.tealBg, alignItems: 'center', justifyContent: 'center' },
  circlePending: { width: 32, height: 32, borderRadius: 16, borderWidth: 2, borderColor: c.line },
  check: { fontSize: 15, fontWeight: '800', color: '#fff' },
  line: { width: 2, flex: 1, minHeight: 12, backgroundColor: c.line, marginTop: 4 },
  lineDone: { backgroundColor: c.teal },
  stepText: { flex: 1, paddingBottom: 6 },
  stepTitle: { fontSize: 15, fontWeight: '600', color: c.navy },
  stepTitleMuted: { color: c.muted2 },
  stepBody: { fontSize: 13, color: c.muted, marginTop: 2, lineHeight: 18 },

  reviewNote: { backgroundColor: c.goodBg, borderRadius: 12, padding: 14, marginTop: 12 },
  reviewNoteText: { fontSize: 13, color: c.good, fontWeight: '600', lineHeight: 19 },

  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 14, marginTop: 12 },
  noticeText: { flex: 1, fontSize: 13, color: c.ink, lineHeight: 19 },

  cta: { backgroundColor: c.brand, borderRadius: 10, paddingVertical: 15, alignItems: 'center', marginTop: 16 },
  ctaText: { fontSize: 15, fontWeight: '700', color: '#fff' },
  ctaGhost: { paddingVertical: 13, alignItems: 'center', marginTop: 4 },
  ctaGhostText: { fontSize: 14, fontWeight: '600', color: c.teal },

  errCircle: { width: 58, height: 58, borderRadius: 29, backgroundColor: c.errBg, alignItems: 'center', justifyContent: 'center' },
  errMark: { fontSize: 28, fontWeight: '800', color: c.err },
  errTitle: { fontSize: 20, fontWeight: '700', color: c.navy, marginTop: 14 },
  errText: { fontSize: 14, color: c.muted, textAlign: 'center', marginTop: 8, lineHeight: 20, paddingHorizontal: 10 },
  retry: { backgroundColor: c.brand, borderRadius: 10, paddingVertical: 14, paddingHorizontal: 26, marginTop: 20 },
  retryText: { fontSize: 15, fontWeight: '700', color: '#ffffff' },
});

