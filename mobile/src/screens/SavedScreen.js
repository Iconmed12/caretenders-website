import React, { useCallback, useState } from 'react';
import { View, Text, TextInput, FlatList, TouchableOpacity, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { c } from '../theme';
import ScreenHeader from '../components/ScreenHeader';
import TenderCard from '../components/TenderCard';
import { IconBookmark, IconFind, IconChevron } from '../icons';
import { useSaved } from '../saved';
import { daysUntil } from '../api';

// Rebuild the tender object a card needs. Normally the full snapshot is stored;
// if it is missing we fall back to the flat columns so the card still renders.
function tenderOf(row) {
  if (row.tender && row.tender.id != null) return row.tender;
  return { id: row.tender_id, title: row.title, org: row.org, deadline: row.deadline };
}

/**
 * Saved tenders: the member's own bookmarked opportunities, with search, sort
 * and remove. Backed by the saved-tenders function via the shared saved state,
 * so a bookmark toggled anywhere in the app shows here.
 */
export default function SavedScreen({ navigation }) {
  const { rows, refresh, toggle } = useSaved();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('recent'); // recent | closing

  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));

  const hasAny = rows.length > 0;

  let visible = rows.filter((r) => {
    if (!q) return true;
    const s = q.toLowerCase();
    return String(r.title || '').toLowerCase().includes(s)
      || String(r.org || '').toLowerCase().includes(s);
  });

  visible = visible.slice().sort((a, b) => {
    if (sort === 'closing') {
      const da = daysUntil(a.deadline);
      const db = daysUntil(b.deadline);
      if (da === null) return 1;
      if (db === null) return -1;
      return da - db;
    }
    return new Date(b.created_at) - new Date(a.created_at);
  });

  const openDetail = (t) =>
    navigation.navigate('Generate', { screen: 'TenderDetail', params: { tender: t } });

  const listHead = (
    <View style={s.listHead}>
      <Text style={s.count}>{visible.length} saved</Text>
      <TouchableOpacity
        style={s.sort}
        activeOpacity={0.7}
        onPress={() => setSort((v) => (v === 'recent' ? 'closing' : 'recent'))}
      >
        <Text style={s.sortText}>Sort by: {sort === 'recent' ? 'Recently saved' : 'Closing soon'}</Text>
        <IconChevron size={14} color={c.muted2} />
      </TouchableOpacity>
    </View>
  );

  return (
    <View style={s.wrap}>
      <ScreenHeader title="Saved" subtitle="Tenders you have bookmarked." />

      {!hasAny ? (
        <View style={s.empty}>
          <View style={s.emptyIcon}><IconBookmark size={26} color={c.muted2} /></View>
          <Text style={s.emptyTitle}>No saved tenders yet</Text>
          <Text style={s.emptyText}>Tap the bookmark on any tender to keep it here for later.</Text>
        </View>
      ) : (
        <>
          <View style={s.searchWrap}>
            <View style={s.search}>
              <IconFind size={18} color={c.muted2} />
              <TextInput
                style={s.searchInput}
                value={q}
                onChangeText={setQ}
                placeholder="Search saved tenders"
                placeholderTextColor={c.muted2}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>
          </View>

          <FlatList
            data={visible}
            keyExtractor={(item) => String(item.tender_id)}
            ListHeaderComponent={listHead}
            renderItem={({ item }) => {
              const t = tenderOf(item);
              return (
                <TenderCard tender={t} onPress={() => openDetail(t)} saved onSave={() => toggle(t)} />
              );
            }}
            contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 28 }}
            showsVerticalScrollIndicator={false}
            ListEmptyComponent={
              <View style={s.noMatch}><Text style={s.emptyText}>No saved tenders match that search.</Text></View>
            }
          />
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: c.bg },
  searchWrap: { paddingHorizontal: 18, paddingTop: 2, paddingBottom: 12 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 12, paddingHorizontal: 14 },
  searchInput: { flex: 1, paddingVertical: 12, fontSize: 14, color: c.ink },
  listHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, marginTop: 2 },
  count: { fontSize: 14, fontWeight: '700', color: c.navy },
  sort: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  sortText: { fontSize: 12.5, color: c.muted, fontWeight: '600' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 34, paddingBottom: 40 },
  emptyIcon: { width: 60, height: 60, borderRadius: 30, backgroundColor: c.white, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  emptyTitle: { fontSize: 17, fontWeight: '700', color: c.navy },
  emptyText: { fontSize: 13.5, color: c.muted, textAlign: 'center', marginTop: 7, lineHeight: 20 },
  noMatch: { padding: 30, alignItems: 'center' },
});
