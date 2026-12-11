import React, { useCallback, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, RefreshControl,
  ActivityIndicator, StyleSheet,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { c } from '../theme';
import TopBar from '../components/TopBar';
import TenderCard from '../components/TenderCard';
import {
  IconFind, IconSliders, IconChevron, IconDoc, IconLink,
  IconHeart, IconBuilding, IconTeam, IconHardhat, IconLaptop,
} from '../icons';
import { useAuth } from '../auth';
import {
  fetchTenders, fetchOngoing, cachedTenders, cachedOngoing, jobState, agoLabel, daysUntil, SECTORS,
} from '../api';

const SECTOR_ICON = { care: IconHeart, facilities: IconBuilding, recruitment: IconTeam, construction: IconHardhat, it: IconLaptop };
// Short display labels for the Home sector shortcuts (the full SECTORS labels
// stay as they are for tags elsewhere).
const SECTOR_SHORT = { care: 'Health & Care', facilities: 'Facilities', recruitment: 'Recruitment', construction: 'Construction', it: 'IT' };
const HOME_SECTORS = SECTORS.filter((x) => x.key !== 'other');

function firstNameOf(user) {
  const meta = (user && user.user_metadata) || {};
  return meta.first_name || meta.firstName || '';
}

function initialsOf(user) {
  const meta = (user && user.user_metadata) || {};
  const first = meta.first_name || meta.firstName || '';
  const last = meta.last_name || meta.lastName || '';
  if (first) return (first.charAt(0) + (last.charAt(0) || '')).toUpperCase();
  return ((user && user.email) || '?').charAt(0).toUpperCase();
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export default function HomeScreen({ navigation }) {
  const { session } = useAuth();
  const user = (session && session.user) || {};
  const token = (session && session.access_token) || '';

  const [tenders, setTenders] = useState(cachedTenders() || []);
  const [jobs, setJobs] = useState(cachedOngoing() || []);
  const [loading, setLoading] = useState(!cachedTenders());
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (isPull) => {
    if (isPull) setRefreshing(true);
    const [tRes, jRes] = await Promise.allSettled([fetchTenders(), fetchOngoing(token)]);
    setTenders(tRes.status === 'fulfilled' ? tRes.value : []);
    setJobs(jRes.status === 'fulfilled' ? jRes.value : []);
    setError(tRes.status === 'rejected' ? 'Could not load tenders. Pull down to try again.' : '');
    setLoading(false);
    setRefreshing(false);
  }, [token]);

  useFocusEffect(useCallback(() => { load(false); }, [load]));

  // Soonest to close first, so the home list leads with what needs attention.
  const latest = tenders
    .slice()
    .sort((a, b) => {
      const da = daysUntil(a.deadline); const db = daysUntil(b.deadline);
      if (da === null) return 1; if (db === null) return -1;
      return da - db;
    })
    .slice(0, 3);

  const running = jobs.filter((j) => ['running', 'queued'].includes(jobState(j)));
  const draftReady = jobs.filter((j) => jobState(j) === 'ready');
  const recent = jobs.slice(0, 2);
  const firstName = firstNameOf(user);

  const openTab = (name, params) => navigation.getParent()?.navigate(name, params);
  const openFind = (sector) => openTab('Generate', { screen: 'Opportunities', params: sector ? { sector } : undefined });
  const openAlerts = () => navigation.navigate('Alerts');

  const stats = [
    { n: jobs.length, label: 'Total bids' },
    { n: running.length, label: 'Generating' },
    { n: draftReady.length, label: 'Draft ready' },
  ];

  return (
    <View style={s.wrap}>
      <TopBar
        brand
        initials={initialsOf(user)}
        alert={running.length > 0}
        onBell={() => openTab('Ongoing')}
        onAvatar={() => openTab('Profile')}
      />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 26 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={c.teal} />}
      >
        {/* Welcome */}
        <View style={[s.pad, { marginTop: 16 }]}>
          <Text style={s.hello}>{greeting()}{firstName ? ', ' + firstName : ''}</Text>
          <Text style={s.helloSub}>Here is your procurement workspace.</Text>
        </View>

        {/* Search opens the full list. */}
        <TouchableOpacity style={s.search} activeOpacity={0.8} onPress={() => openFind()}>
          <IconFind size={18} color={c.muted2} />
          <Text style={s.searchText} numberOfLines={1}>Search tenders, keywords or reference</Text>
          <TouchableOpacity
            onPress={openAlerts}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityRole="button"
            accessibilityLabel="Tender alerts"
          >
            <IconSliders size={18} color={c.teal} />
          </TouchableOpacity>
        </TouchableOpacity>

        {/* Workspace overview */}
        <TouchableOpacity style={s.stats} activeOpacity={0.85} onPress={() => openTab('Ongoing')}>
          {stats.map((st, i) => (
            <React.Fragment key={st.label}>
              {i > 0 && <View style={s.statDivide} />}
              <View style={s.stat}>
                <Text style={s.statNum}>{st.n}</Text>
                <Text style={s.statLabel}>{st.label}</Text>
              </View>
            </React.Fragment>
          ))}
        </TouchableOpacity>

        {/* Two quick actions. */}
        <View style={[s.pad, s.tiles]}>
          <TouchableOpacity style={[s.tile, s.tileFind]} activeOpacity={0.9} onPress={() => openFind()}>
            <View style={s.tileIconFind}><IconFind size={18} color="#fff" /></View>
            <Text style={s.tileTitleFind}>Find a tender</Text>
            <Text style={s.tileBodyFind}>Browse live opportunities.</Text>
          </TouchableOpacity>

          <TouchableOpacity style={s.tile} activeOpacity={0.9} onPress={() => openTab('Generate', { screen: 'Sat' })}>
            <View style={s.tileIconNavy}><IconLink size={18} color={c.navy} /></View>
            <Text style={s.tileTitle}>Send a Tender (SAT)</Text>
            <Text style={s.tileBody}>Submit an external opportunity.</Text>
          </TouchableOpacity>
        </View>

        {/* Browse by sector */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>Browse by sector</Text>
          <TouchableOpacity onPress={() => openFind()} activeOpacity={0.7} style={s.viewAll}>
            <Text style={s.viewAllText}>View all</Text>
            <IconChevron size={15} color={c.navy} />
          </TouchableOpacity>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.sectorRow}>
          {HOME_SECTORS.map((sec) => {
            const Icon = SECTOR_ICON[sec.key] || IconDoc;
            return (
              <TouchableOpacity key={sec.key} style={s.sectorTile} activeOpacity={0.85} onPress={() => openFind(sec.key)}>
                <View style={s.sectorIcon}><Icon size={20} color={c.navy} /></View>
                <Text style={s.sectorLabel} numberOfLines={1}>{SECTOR_SHORT[sec.key] || sec.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Latest opportunities */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>Latest opportunities</Text>
          <TouchableOpacity onPress={() => openFind()} activeOpacity={0.7} style={s.viewAll}>
            <Text style={s.viewAllText}>View all</Text>
            <IconChevron size={15} color={c.navy} />
          </TouchableOpacity>
        </View>

        <View style={s.pad}>
          {loading ? (
            <ActivityIndicator color={c.teal} style={{ marginTop: 20 }} />
          ) : latest.length === 0 ? (
            <View style={s.none}>
              <Text style={s.noneTitle}>{error ? 'Could not load' : 'Nothing open right now'}</Text>
              <Text style={s.noneText}>{error || 'We check for new public sector contracts every day.'}</Text>
            </View>
          ) : (
            latest.map((t) => (
              <TenderCard key={String(t.id)} tender={t} onPress={() => navigation.navigate('TenderDetail', { tender: t })} />
            ))
          )}
        </View>

        {recent.length > 0 && (
          <>
            <View style={s.section}>
              <Text style={s.sectionTitle}>Recent activity</Text>
              <TouchableOpacity onPress={() => openTab('Ongoing')} activeOpacity={0.7} style={s.viewAll}>
                <Text style={s.viewAllText}>View all</Text>
                <IconChevron size={15} color={c.navy} />
              </TouchableOpacity>
            </View>
            <View style={s.pad}>
              {recent.map((j) => {
                const st = jobState(j);
                const when = st === 'ready' ? 'Generated ' + agoLabel(j.completed_at || j.created_at)
                  : st === 'failed' ? 'Did not finish' : 'Started ' + agoLabel(j.created_at);
                return (
                  <TouchableOpacity
                    key={String(j.id)}
                    style={s.actRow}
                    activeOpacity={0.8}
                    onPress={() => openTab('Ongoing')}
                  >
                    <View style={s.actIcon}><IconDoc size={16} color={c.navy} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.actTitle} numberOfLines={1}>{j.tender_title}</Text>
                      <Text style={s.actWhen}>{when}</Text>
                    </View>
                    <IconChevron size={16} color={c.muted2} />
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: c.bg },
  pad: { paddingHorizontal: 16 },

  hello: { fontSize: 25, fontWeight: '700', color: c.navy, letterSpacing: -0.4 },
  helloSub: { fontSize: 14, color: c.muted, marginTop: 4 },

  search: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, marginHorizontal: 16, marginTop: 14 },
  searchText: { flex: 1, fontSize: 14, color: c.muted2 },

  stats: { flexDirection: 'row', alignItems: 'center', backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 12, marginHorizontal: 16, marginTop: 12, paddingVertical: 14 },
  stat: { flex: 1, alignItems: 'center' },
  statDivide: { width: 1, alignSelf: 'stretch', backgroundColor: c.line2, marginVertical: 2 },
  statNum: { fontSize: 20, fontWeight: '700', color: c.navy },
  statLabel: { fontSize: 12, color: c.muted, marginTop: 3 },

  tiles: { flexDirection: 'row', gap: 12, marginTop: 14 },
  tile: { flex: 1, borderRadius: 12, padding: 14, backgroundColor: c.white, borderWidth: 1, borderColor: c.line },
  tileFind: { backgroundColor: c.teal, borderColor: c.teal },
  tileIconFind: { width: 36, height: 36, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  tileTitleFind: { fontSize: 15, fontWeight: '700', color: '#fff' },
  tileBodyFind: { fontSize: 12.5, color: 'rgba(255,255,255,0.92)', marginTop: 5, lineHeight: 17 },
  tileIconNavy: { width: 36, height: 36, borderRadius: 10, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  tileTitle: { fontSize: 15, fontWeight: '700', color: c.navy },
  tileBody: { fontSize: 12.5, color: c.muted, marginTop: 5, lineHeight: 17 },

  section: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, marginTop: 22, marginBottom: 12 },
  sectionTitle: { fontSize: 18, fontWeight: '700', color: c.navy, letterSpacing: -0.3 },
  viewAll: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  viewAllText: { fontSize: 13, fontWeight: '600', color: c.navy },

  sectorRow: { paddingHorizontal: 16, gap: 10 },
  sectorTile: { width: 92, backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 12, paddingVertical: 14, paddingHorizontal: 8, alignItems: 'center', gap: 9 },
  sectorIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center' },
  sectorLabel: { fontSize: 12, fontWeight: '600', color: c.navy, textAlign: 'center' },

  none: { backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderStyle: 'dashed', borderRadius: 12, paddingVertical: 28, paddingHorizontal: 22, alignItems: 'center' },
  noneTitle: { fontSize: 15, fontWeight: '700', color: c.navy },
  noneText: { fontSize: 13, color: c.muted, textAlign: 'center', marginTop: 7, lineHeight: 19 },

  actRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 13, marginBottom: 10 },
  actIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: c.tealBg, alignItems: 'center', justifyContent: 'center' },
  actTitle: { fontSize: 15, fontWeight: '600', color: c.navy },
  actWhen: { fontSize: 12, color: c.muted, marginTop: 3, fontWeight: '500' },
});
