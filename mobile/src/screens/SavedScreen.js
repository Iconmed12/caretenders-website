import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { c } from '../theme';
import ScreenHeader from '../components/ScreenHeader';
import { IconBookmark } from '../icons';

/**
 * Saved tenders. Bookmarking is backed by the member's own saved list (added in
 * the Saved-tenders backend step). Until a member saves anything, this is a
 * centred empty state rather than a blank page.
 */
export default function SavedScreen() {
  return (
    <View style={s.wrap}>
      <ScreenHeader title="Saved" subtitle="Tenders you have bookmarked." />

      <View style={s.empty}>
        <View style={s.emptyIcon}><IconBookmark size={26} color={c.muted2} /></View>
        <Text style={s.emptyTitle}>No saved tenders yet</Text>
        <Text style={s.emptyText}>Tap the bookmark on any tender to keep it here for later.</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: c.bg },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 34, paddingBottom: 40 },
  emptyIcon: { width: 60, height: 60, borderRadius: 30, backgroundColor: c.white, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  emptyTitle: { fontSize: 17, fontWeight: '700', color: c.navy },
  emptyText: { fontSize: 13.5, color: c.muted, textAlign: 'center', marginTop: 7, lineHeight: 20 },
});
