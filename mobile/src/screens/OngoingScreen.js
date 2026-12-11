import React, { useCallback, useState } from 'react';
import {
  View, Text, FlatList, RefreshControl, TouchableOpacity, TextInput,
  ActivityIndicator, StyleSheet,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { c } from '../theme';
import ScreenHeader from '../components/ScreenHeader';
import { useAuth } from '../auth';
import { fetchOngoing, cachedOngoing, jobState, jobStageLabel, agoLabel, orderRef } from '../api';
import { IconFind, IconDoc, IconChevron, IconPlus } from '../icons';

const FILTERS = ['All bids', 'Generating', 'Draft ready'];

/**
 * Everything this member has started, so a bid is never started twice and a
 * long run can be walked away from. Reading only: the writing runs on the
 * server. Refreshes on focus and polls while focused so a running bid updates
 * its stage and flips to ready on its own.
 */
export default function OngoingScreen({ navigation }) {
  const { session } = useAuth();
  const token = (session && session.access_token) || '';

  const [jobs, setJobs] = useState(cachedOngoing() || []);
  const [loading, setLoading] = useState(!cachedOngoing());
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('All bids');

  const load = useCallback(async (isPull) => {
    if (isPull) setRefreshing(true);
    try {
      setJobs(await fetchOngoing(token));
      setError('');
    } catch (e) {
      setError('Could not load your bids. Pull down to try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useFocusEffect(useCallback(() => {
    load(false);
    const id = setInterval(() => load(false), 10000);
    return () => clearInterval(id);
  }, [load]));

  function newBid() { navigation.navigate('Generate', { screen: 'Opportunities' }); }

  function openJob(job) {
    const state = jobState(job);
    if (state === 'ready') {
      navigation.navigate('Generate', {
        screen: 'BidReady',
        params: { tender: { id: job.tender_id, title: job.tender_title, org: job.org }, ref: orderRef(job) },
      });
    }
  }

  function renderItem({ item }) {
    const state = jobState(item);
    const chip = {
      running: { text: jobStageLabel(item), style: s.chipRun, textStyle: s.chipRunText },
      queued: { text: 'Queued', style: s.chipWait, textStyle: s.chipWaitText },
      ready: { text: 'Draft ready', style: s.chipDone, textStyle: s.chipDoneText },
      failed: { text: 'Generation failed', style: s.chipFail, textStyle: s.chipFailText },
    }[state];

    const when = state === 'ready'
      ? 'Generated ' + agoLabel(item.completed_at || item.created_at)
      : state === 'failed'
        ? agoLabel(item.created_at)
        : 'Started ' + agoLabel(item.created_at);

    return (
      <TouchableOpacity
        style={s.card}
        activeOpacity={state === 'ready' ? 0.8 : 1}
        onPress={() => openJob(item)}
      >
        <View style={s.cardTop}>
          <Text style={s.ref} numberOfLines={1}>{orderRef(item)}</Text>
          <View style={[s.chip, chip.style]}>
            <Text style={[s.chipText, chip.textStyle]}>{chip.text}</Text>
          </View>
        </View>

        <Text style={s.title} numberOfLines={2}>{item.tender_title}</Text>
        {!!item.org && <Text style={s.org} numberOfLines={1}>{item.org}</Text>}

        {state === 'running' && (
          <View style={s.bar}><View style={s.barFill} /></View>
        )}

        <View style={s.cardFoot}>
          <Text style={s.when} numberOfLines={1}>{when}</Text>
          {state === 'ready' && (
            <View style={s.openRow}>
              <IconDoc size={15} color={c.teal} />
              <Text style={s.link}>Open bid</Text>
              <IconChevron size={15} color={c.teal} />
            </View>
          )}
        </View>

        {state === 'failed' && (
          <Text style={s.failNote}>Something went wrong. Open the tender to start it again.</Text>
        )}
      </TouchableOpacity>
    );
  }

  const running = jobs.filter((j) => ['running', 'queued'].includes(jobState(j))).length;
  const ready = jobs.filter((j) => jobState(j) === 'ready').length;

  const shown = jobs.filter((j) => {
    const state = jobState(j);
    if (filter === 'Generating' && !['running', 'queued'].includes(state)) return false;
    if (filter === 'Draft ready' && state !== 'ready') return false;
    if (!q) return true;
    const needle = q.toLowerCase();
    return String(j.tender_title || '').toLowerCase().includes(needle)
      || String(orderRef(j) || '').toLowerCase().includes(needle)
      || String(j.org || '').toLowerCase().includes(needle);
  });

  const newBidBtn = (
    <TouchableOpacity style={s.newBid} activeOpacity={0.85} onPress={newBid} accessibilityRole="button" accessibilityLabel="New bid">
      <IconPlus size={16} color="#fff" />
      <Text style={s.newBidText}>New bid</Text>
    </TouchableOpacity>
  );

  const listHead = jobs.length > 0 ? (
    <View>
      <View style={s.stats}>
        <View style={s.stat}><Text style={s.statNum}>{jobs.length}</Text><Text style={s.statLabel}>Total bids</Text></View>
        <View style={s.statDivide} />
        <View style={s.stat}><Text style={[s.statNum, { color: c.amber }]}>{running}</Text><Text style={s.statLabel}>Generating</Text></View>
        <View style={s.statDivide} />
        <View style={s.stat}><Text style={[s.statNum, { color: c.good }]}>{ready}</Text><Text style={s.statLabel}>Draft ready</Text></View>
      </View>

      <View style={s.search}>
        <IconFind size={17} color={c.muted2} />
        <TextInput
          style={s.searchInput}
          value={q}
          onChangeText={setQ}
          placeholder="Search bids or references"
          placeholderTextColor={c.muted2}
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>

      <View style={s.filters}>
        {FILTERS.map((f) => (
          <TouchableOpacity key={f} onPress={() => setFilter(f)} style={[s.fTab, filter === f && s.fTabOn]} activeOpacity={0.8}>
            <Text style={[s.fText, filter === f && s.fTextOn]}>{f}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  ) : null;

  if (loading) {
    return (
      <View style={s.wrap}>
        <ScreenHeader title="My Bids" subtitle="Manage and track your bids." right={newBidBtn} />
        <View style={s.centre}><ActivityIndicator color={c.teal} /></View>
      </View>
    );
  }

  return (
    <View style={s.wrap}>
      <ScreenHeader title="My Bids" subtitle="Manage and track your bids." right={newBidBtn} />

      <FlatList
        data={shown}
        keyExtractor={(j) => String(j.id)}
        renderItem={renderItem}
        ListHeaderComponent={listHead}
        contentContainerStyle={{ padding: 16, paddingTop: 10, paddingBottom: 28, flexGrow: 1 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={c.teal} />
        }
        ListEmptyComponent={
          jobs.length > 0 ? (
            <Text style={s.noMatch}>No bids match that filter.</Text>
          ) : (
            <View style={s.empty}>
              <Text style={s.emptyTitle}>{error ? 'Could not load' : 'Nothing started yet'}</Text>
              <Text style={s.emptyText}>
                {error || 'Find a tender you want to bid for and tap Generate bid. It will appear here while it is being written.'}
              </Text>
            </View>
          )
        }
      />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: c.bg },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  newBid: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.navy, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 },
  newBidText: { fontSize: 13.5, fontWeight: '700', color: '#fff' },

  stats: { flexDirection: 'row', alignItems: 'center', backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 12, paddingVertical: 14, marginBottom: 12 },
  stat: { flex: 1, alignItems: 'center' },
  statDivide: { width: 1, alignSelf: 'stretch', backgroundColor: c.line2, marginVertical: 2 },
  statNum: { fontSize: 22, fontWeight: '700', color: c.navy },
  statLabel: { fontSize: 12, color: c.muted, marginTop: 3 },

  search: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 12, paddingHorizontal: 14 },
  searchInput: { flex: 1, paddingVertical: 12, fontSize: 14, color: c.ink },

  filters: { flexDirection: 'row', gap: 8, marginTop: 12 },
  fTab: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: c.line, backgroundColor: c.white },
  fTabOn: { backgroundColor: c.navy, borderColor: c.navy },
  fText: { fontSize: 12.5, fontWeight: '600', color: c.muted },
  fTextOn: { color: '#fff' },

  card: { backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 14, marginTop: 10 },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  ref: { fontSize: 11.5, color: c.muted2, fontWeight: '700', letterSpacing: 0.3, flexShrink: 1 },
  title: { fontSize: 16, fontWeight: '600', color: c.navy, lineHeight: 21, marginTop: 7 },
  org: { fontSize: 13, color: c.muted, marginTop: 3 },

  bar: { height: 5, borderRadius: 3, backgroundColor: c.line, overflow: 'hidden', marginTop: 10 },
  // Indeterminate on purpose: the server records that a run is in progress but
  // not how far through it is, so a precise percentage would be invented.
  barFill: { height: '100%', width: '45%', borderRadius: 3, backgroundColor: c.brand },

  cardFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 11 },
  when: { fontSize: 12, color: c.muted2, flexShrink: 1 },
  openRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  link: { fontSize: 13.5, fontWeight: '700', color: c.teal },

  chip: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  chipText: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.2 },
  chipRun: { backgroundColor: c.tealBg }, chipRunText: { color: c.teal },
  chipWait: { backgroundColor: '#fbf2e2' }, chipWaitText: { color: c.amber },
  chipDone: { backgroundColor: c.goodBg }, chipDoneText: { color: c.good },
  chipFail: { backgroundColor: c.errBg }, chipFailText: { color: c.err },

  failNote: { fontSize: 11.5, color: c.muted, lineHeight: 17, marginTop: 8 },
  noMatch: { fontSize: 12.5, color: c.muted2, textAlign: 'center', marginTop: 24 },

  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 30, paddingBottom: 60 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: c.navy },
  emptyText: { fontSize: 13, color: c.muted, textAlign: 'center', marginTop: 7, lineHeight: 20 },
});
