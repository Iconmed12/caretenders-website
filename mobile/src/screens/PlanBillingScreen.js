import React, { useCallback, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  ActivityIndicator, Linking,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { c } from '../theme';
import { useAuth } from '../auth';
import { fetchMembership, fetchTeam, fetchReviewAllowance } from '../api';
import { IconCard, IconClock, IconTeam, IconLock, IconLink } from '../icons';

const WEB = 'https://getcana.co.uk';

// current_period_end can be an ISO string or a unix seconds number. Show it as
// "12 October 2026", or null if we cannot read it.
function formatDate(v) {
  if (!v) return null;
  let d;
  if (typeof v === 'number') d = new Date(v * 1000);
  else if (/^\d+$/.test(String(v))) d = new Date(Number(v) * 1000);
  else d = new Date(v);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

function termLabel(months) {
  if (months === 1) return 'Billed monthly';
  if (months === 12) return 'Billed annually';
  if (months) return 'Every ' + months + ' months';
  return 'Subscription';
}

function planTitle(plan) {
  if (!plan) return 'Your plan';
  return plan.charAt(0).toUpperCase() + plan.slice(1) + ' plan';
}

function Detail({ icon: Icon, label, value }) {
  return (
    <View style={s.detail}>
      <View style={s.detailLabel}>
        <Icon size={15} color={c.muted} />
        <Text style={s.detailLabelText}>{label}</Text>
      </View>
      <Text style={s.detailValue}>{value}</Text>
    </View>
  );
}

// One included-review line, showing real usage from the allowance record.
function AllowanceRow({ label, box }) {
  const limit = box.limit || 0;
  const used = box.used || 0;
  const remaining = box.remaining != null ? box.remaining : Math.max(0, limit - used);
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <View style={s.alw}>
      <View style={s.alwTop}>
        <Text style={s.alwLabel}>{label}</Text>
        <Text style={s.alwCount}>{remaining} of {limit} left</Text>
      </View>
      <View style={s.alwBar}><View style={[s.alwFill, { width: pct + '%' }]} /></View>
    </View>
  );
}

export default function PlanBillingScreen() {
  const { session } = useAuth();
  const user = (session && session.user) || {};
  const token = (session && session.access_token) || '';

  const [mem, setMem] = useState(null);
  const [team, setTeam] = useState(null);
  const [allowance, setAllowance] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    let alive = true;
    setLoading(true);
    Promise.all([fetchMembership(user.email), fetchTeam(token), fetchReviewAllowance(token)])
      .then(([m, t, a]) => {
        if (!alive) return;
        setMem(m);
        setTeam(t);
        setAllowance(a);
        setLoading(false);
      })
      .catch(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [user.email, token]);

  useFocusEffect(load);

  const openWeb = (path) => Linking.openURL(WEB + (path || '')).catch(() => {});

  if (loading) {
    return <View style={s.centre}><ActivityIndicator color={c.teal} /></View>;
  }

  const isMember = !!(mem && mem.member);
  const active = isMember && (!mem.status || mem.status === 'active');
  const renews = formatDate(mem && mem.current_period_end);

  // Seats, only when the person is in a company circle.
  let seatsValue = null;
  if (team && team.role) {
    const members = (team.members || []).length;
    const limit = team.enterprise && team.enterprise.seat_limit;
    seatsValue = (team.role === 'owner' && limit)
      ? members + ' of ' + limit + ' in use'
      : members + (members === 1 ? ' person' : ' people');
  }

  const full = allowance && allowance.full;
  const response = allowance && allowance.response;
  const hasAllowance = (full && full.limit > 0) || (response && response.limit > 0);

  return (
    <ScrollView style={s.wrap} contentContainerStyle={{ padding: 16, paddingBottom: 30 }} showsVerticalScrollIndicator={false}>
      <Text style={s.h1}>Membership & billing</Text>
      <Text style={s.sub}>Your membership, allowance and renewal.</Text>

      {!isMember ? (
        <View style={s.card}>
          <Text style={s.noneTitle}>No active membership</Text>
          <Text style={s.noneBody}>You do not have a Cana membership on this account yet. Membership is set up on our website.</Text>
          <TouchableOpacity style={s.cta} activeOpacity={0.9} onPress={() => openWeb('/plans.html')}>
            <Text style={s.ctaText}>See membership</Text>
            <IconLink size={15} color="#ffffff" />
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <View style={s.card}>
            <View style={s.planTop}>
              <View style={s.planLeft}>
                <View style={s.planIcon}><IconCard size={19} color={c.navy} /></View>
                <View>
                  <Text style={s.planName}>{planTitle(mem.plan)}</Text>
                  <Text style={s.planTerm}>{termLabel(mem.term_months)}</Text>
                </View>
              </View>
              <View style={[s.status, active ? s.statusOn : s.statusOff]}>
                <Text style={[s.statusText, active ? s.statusTextOn : s.statusTextOff]}>
                  {active ? 'Active' : 'Expired'}
                </Text>
              </View>
            </View>

            {(renews || seatsValue) && (
              <View style={s.details}>
                {renews && <Detail icon={IconClock} label={active ? 'Renews on' : 'Ended on'} value={renews} />}
                {seatsValue && <Detail icon={IconTeam} label="Seats" value={seatsValue} />}
              </View>
            )}
          </View>

          {/* Real included-review allowance for this month */}
          <Text style={s.section}>THIS MONTH'S REVIEW ALLOWANCE</Text>
          <View style={s.card}>
            {hasAllowance ? (
              <>
                {full && full.limit > 0 && <AllowanceRow label="Full tender reviews" box={full} />}
                {response && response.limit > 0 && (
                  <View style={full && full.limit > 0 ? s.alwDivider : null}>
                    <AllowanceRow label="Response reviews" box={response} />
                  </View>
                )}
                <Text style={s.alwNote}>
                  {allowance && allowance.shared ? 'Shared across your team. ' : ''}
                  Resets at the start of each month. Extra reviews are charged on account.
                </Text>
              </>
            ) : (
              <Text style={s.noneBody}>
                Expert reviews are available on request and charged to your account. You can request one from any bid.
              </Text>
            )}
          </View>
        </>
      )}

      <View style={s.note}>
        <IconLock size={15} color={c.muted} />
        <Text style={s.noteText}>Membership changes and payment details are handled securely on getcana.co.uk.</Text>
      </View>

      <TouchableOpacity style={s.cta} activeOpacity={0.9} onPress={() => openWeb('/plans.html')}>
        <Text style={s.ctaText}>{isMember ? 'Manage membership' : 'See membership'}</Text>
        <IconLink size={15} color="#ffffff" />
      </TouchableOpacity>
      <TouchableOpacity style={s.secondary} activeOpacity={0.85} onPress={() => openWeb('/invoices.html')}>
        <Text style={s.secondaryText}>View invoices</Text>
        <IconLink size={15} color={c.navy} />
      </TouchableOpacity>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: c.bg },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg },
  h1: { fontSize: 25, fontWeight: '700', color: c.navy, letterSpacing: -0.4 },
  sub: { fontSize: 14, color: c.muted, marginTop: 4 },

  card: { backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 16, marginTop: 14 },

  planTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  planLeft: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  planIcon: { width: 40, height: 40, borderRadius: 11, backgroundColor: c.tealBg, alignItems: 'center', justifyContent: 'center' },
  planName: { fontSize: 16, fontWeight: '700', color: c.navy },
  planTerm: { fontSize: 12, color: c.muted, marginTop: 1 },
  status: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  statusOn: { backgroundColor: c.goodBg }, statusOff: { backgroundColor: c.errBg },
  statusText: { fontSize: 10.5, fontWeight: '700' },
  statusTextOn: { color: c.good }, statusTextOff: { color: c.err },

  details: { borderTopWidth: 1, borderTopColor: c.line2, marginTop: 14, paddingTop: 8 },
  detail: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 7 },
  detailLabel: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  detailLabelText: { fontSize: 13.5, color: c.muted },
  detailValue: { fontSize: 13.5, fontWeight: '600', color: c.navy },

  section: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.7, color: c.muted2, marginTop: 20, marginBottom: 8 },

  alw: { paddingVertical: 4 },
  alwDivider: { borderTopWidth: 1, borderTopColor: c.line2, marginTop: 12, paddingTop: 12 },
  alwTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  alwLabel: { fontSize: 14, fontWeight: '600', color: c.navy },
  alwCount: { fontSize: 12.5, fontWeight: '700', color: c.teal },
  alwBar: { height: 6, borderRadius: 3, backgroundColor: c.bg, overflow: 'hidden' },
  alwFill: { height: '100%', borderRadius: 3, backgroundColor: c.teal },
  alwNote: { fontSize: 11.5, color: c.muted, lineHeight: 17, marginTop: 12 },

  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, backgroundColor: c.tealBg, borderRadius: 12, padding: 13, marginTop: 18 },
  noteText: { flex: 1, fontSize: 11.5, color: c.muted, lineHeight: 17 },

  cta: { flexDirection: 'row', gap: 6, backgroundColor: c.brand, borderRadius: 10, paddingVertical: 15, alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  ctaText: { fontSize: 15, fontWeight: '700', color: '#ffffff' },
  secondary: { flexDirection: 'row', gap: 6, backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 10, paddingVertical: 14, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  secondaryText: { fontSize: 15, fontWeight: '600', color: c.navy },

  noneTitle: { fontSize: 16, fontWeight: '700', color: c.navy },
  noneBody: { fontSize: 13.5, color: c.muted, marginTop: 6, lineHeight: 19 },
});
