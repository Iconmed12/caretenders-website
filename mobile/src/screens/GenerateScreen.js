import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, RefreshControl, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { c } from '../theme';
import ScreenHeader from '../components/ScreenHeader';
import { useAuth } from '../auth';
import { fetchOngoing, cachedOngoing, jobState, jobStageLabel, agoLabel, orderRef } from '../api';
import { IconFilePlus, IconSend, IconDoc, IconChevron, IconArrowRight } from '../icons';

/**
 * The Generate hub: one place to start or continue a bid. Every action here
 * routes into an existing screen, nothing is duplicated:
 *  - Browse tenders  -> the tender list (Opportunities) in this stack
 *  - Send a tender   -> the S.A.T request screen in this stack
 *  - Recent generations / My Bids -> the My Bids tab and the bid itself
 */
export default function GenerateScreen({ navigation }) {
  const { session } = useAuth();
  const token = (session && session.access_token) || '';

  const [jobs, setJobs] = useState(cachedOngoing() || []);

  const load = useCallback(async () => {
    try { setJobs(await fetchOngoing(token)); } catch (e) { /* keep cached */ }
  }, [token]);

  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const openTab = (name) => navigation.getParent()?.navigate(name);
  const recent = jobs.slice(0, 3);

  function openJob(job) {
    const state = jobState(job);
    if (state === 'ready') {
      navigation.navigate('BidReady', {
        tender: { id: job.tender_id, title: job.tender_title, org: job.org },
        ref: orderRef(job),
      });
    } else {
      openTab('Ongoing');
    }
  }

  function chipFor(state) {
    return {
      running: { text: 'Generating', style: s.chipRun, textStyle: s.chipRunText },
      queued: { text: 'Queued', style: s.chipWait, textStyle: s.chipWaitText },
      ready: { text: 'Draft ready', style: s.chipDone, textStyle: s.chipDoneText },
      failed: { text: 'Did not finish', style: s.chipFail, textStyle: s.chipFailText },
    }[state] || { text: '', style: s.chipWait, textStyle: s.chipWaitText };
  }

  return (
    <View style={s.wrap}>
      <ScreenHeader title="Generate" subtitle="Start a bid or pick up where you left off." onBell={() => openTab('Ongoing')} />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.teal} />}
      >
        {/* Two ways to start a bid. */}
        <View style={s.tiles}>
          <TouchableOpacity style={[s.tile, s.tileNavy]} activeOpacity={0.9} onPress={() => navigation.navigate('Opportunities')}>
            <View style={s.tileIconLight}><IconFilePlus size={20} color="#fff" /></View>
            <Text style={s.tileTitleLight}>Browse tenders</Text>
            <Text style={s.tileBodyLight}>Pick one and generate a bid.</Text>
          </TouchableOpacity>

          <TouchableOpacity style={s.tile} activeOpacity={0.9} onPress={() => navigation.navigate('Sat')}>
            <View style={s.tileIconTeal}><IconSend size={19} color={c.teal} /></View>
            <Text style={s.tileTitle}>Send a tender</Text>
            <Text style={s.tileBody}>Share one and we find it for you.</Text>
          </TouchableOpacity>
        </View>

        {/* Recent generations, straight from My Bids. */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>Recent generations</Text>
          <TouchableOpacity onPress={() => openTab('Ongoing')} activeOpacity={0.7} style={s.viewAll}>
            <Text style={s.viewAllText}>My Bids</Text>
            <IconChevron size={15} color={c.navy} />
          </TouchableOpacity>
        </View>

        {recent.length === 0 ? (
          <View style={s.none}>
            <Text style={s.noneTitle}>Nothing started yet</Text>
            <Text style={s.noneText}>Browse a tender and tap Generate bid. Your drafts appear here.</Text>
          </View>
        ) : (
          recent.map((j) => {
            const state = jobState(j);
            const chip = chipFor(state);
            const when = state === 'ready'
              ? 'Generated ' + agoLabel(j.completed_at || j.created_at)
              : state === 'running'
                ? jobStageLabel(j)
                : 'Started ' + agoLabel(j.created_at);
            return (
              <TouchableOpacity key={String(j.id)} style={s.row} activeOpacity={0.8} onPress={() => openJob(j)}>
                <View style={s.rowIcon}><IconDoc size={16} color={c.navy} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={s.rowTitle} numberOfLines={1}>{j.tender_title}</Text>
                  <Text style={s.rowWhen} numberOfLines={1}>{when}</Text>
                </View>
                <View style={[s.chip, chip.style]}>
                  <Text style={[s.chipText, chip.textStyle]}>{chip.text}</Text>
                </View>
              </TouchableOpacity>
            );
          })
        )}

        {/* Clear path to the full list. */}
        <TouchableOpacity style={s.allBtn} activeOpacity={0.85} onPress={() => openTab('Ongoing')}>
          <Text style={s.allBtnText}>View all my bids</Text>
          <IconArrowRight size={16} color={c.navy} />
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: c.bg },

  tiles: { flexDirection: 'row', gap: 12 },
  tile: { flex: 1, borderRadius: 12, padding: 14, backgroundColor: c.white, borderWidth: 1, borderColor: c.line },
  tileNavy: { backgroundColor: c.navy, borderColor: c.navy },
  tileIconLight: { width: 38, height: 38, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  tileIconTeal: { width: 38, height: 38, borderRadius: 10, backgroundColor: c.tealBg, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  tileTitleLight: { fontSize: 15, fontWeight: '700', color: '#fff' },
  tileBodyLight: { fontSize: 12.5, color: 'rgba(255,255,255,0.85)', marginTop: 5, lineHeight: 17 },
  tileTitle: { fontSize: 15, fontWeight: '700', color: c.navy },
  tileBody: { fontSize: 12.5, color: c.muted, marginTop: 5, lineHeight: 17 },

  section: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 24, marginBottom: 12 },
  sectionTitle: { fontSize: 18, fontWeight: '700', color: c.navy, letterSpacing: -0.3 },
  viewAll: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  viewAllText: { fontSize: 13, fontWeight: '600', color: c.navy },

  none: { backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderStyle: 'dashed', borderRadius: 12, paddingVertical: 26, paddingHorizontal: 22, alignItems: 'center' },
  noneTitle: { fontSize: 15, fontWeight: '700', color: c.navy },
  noneText: { fontSize: 13, color: c.muted, textAlign: 'center', marginTop: 7, lineHeight: 19 },

  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 13, marginBottom: 10 },
  rowIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: c.tealBg, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 15, fontWeight: '600', color: c.navy },
  rowWhen: { fontSize: 12, color: c.muted, marginTop: 3, fontWeight: '500' },

  chip: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  chipText: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.2 },
  chipRun: { backgroundColor: c.tealBg }, chipRunText: { color: c.teal },
  chipWait: { backgroundColor: '#fbf2e2' }, chipWaitText: { color: c.amber },
  chipDone: { backgroundColor: c.goodBg }, chipDoneText: { color: c.good },
  chipFail: { backgroundColor: c.errBg }, chipFailText: { color: c.err },

  allBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 12, paddingVertical: 14, marginTop: 6 },
  allBtnText: { fontSize: 14, fontWeight: '700', color: c.navy },
});
