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
  IconFind, IconSliders, IconChevron,
  IconHeart, IconBuilding, IconTeam, IconHardhat, IconLaptop,
} from '../icons';
import { useAuth } from '../auth';
import { useSaved } from '../saved';
import {
  fetchTenders, fetchOngoing, cachedTenders, cachedOngoing, jobState, daysUntil, SECTORS,
} from '../api';

const SECTOR_ICON = { care: IconHeart, facilities: IconBuilding, recruitment: IconTeam, construction: IconHardhat, it: IconLaptop };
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
  const { isSaved, toggle } = useSaved();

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
  const firstName = firstNameOf(user);

  const openTab = (name, params) => navigation.getParent()?.navigate(name, params);
  const openFind = (sector) => openTab('Generate', { screen: 'Opportunities', params: sector ? { sector } : undefined });
  const openAlerts = () => navigation.navigate('Alerts');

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

        {/* Browse by sector: a compact list, full names, one tap to filter. */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>Browse by sector</Text>
          <TouchableOpacity onPress={() => openFind()} activeOpacity={0.7} style={s.viewAll}>
            <Text style={s.viewAllText}>View all</Text>
            <IconChevron size={15} color={c.navy} />
          </TouchableOpacity>
        </View>
        <View style={s.pad}>
          <View style={s.sectorList}>
            {HOME_SECTORS.map((sec, i) => {
              const Icon = SECTOR_ICON[sec.key] || IconFind;
              return (
                <TouchableOpacity
                  key={sec.key}
                  style={[s.sectorRow, i < HOME_SECTORS.length - 1 && s.sectorRowBorder]}
                  activeOpacity={0.75}
                  onPress={() => openFind(sec.key)}
                >
                  <View style={s.sectorIcon}><Icon size={17} color={c.navy} /></View>
                  <Text style={s.sectorName}>{sec.label}</Text>
                  <IconChevron size={16} color={c.muted2} />
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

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
              <TenderCard key={String(t.id)} tender={t} onPress={() => navigation.navigate('TenderDetail', { tender: t })} saved={isSaved(t)} onSave={() => toggle(t)} />
            ))
          )}
        </View>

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

  section: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, marginTop: 22, marginBottom: 12 },
  sectionTitle: { fontSize: 18, fontWeight: '700', color: c.navy, letterSpacing: -0.3 },
  viewAll: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  viewAllText: { fontSize: 13, fontWeight: '600', color: c.navy },

  sectorList: { backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 12, overflow: 'hidden' },
  sectorRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 13 },
  sectorRowBorder: { borderBottomWidth: 1, borderBottomColor: c.line2 },
  sectorIcon: { width: 34, height: 34, borderRadius: 9, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center' },
  sectorName: { flex: 1, fontSize: 14.5, fontWeight: '600', color: c.navy },

  none: { backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderStyle: 'dashed', borderRadius: 12, paddingVertical: 28, paddingHorizontal: 22, alignItems: 'center' },
  noneTitle: { fontSize: 15, fontWeight: '700', color: c.navy },
  noneText: { fontSize: 13, color: c.muted, textAlign: 'center', marginTop: 7, lineHeight: 19 },
});
