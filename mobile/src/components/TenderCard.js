import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { c } from '../theme';
import { sectorOf, valueLabel, daysUntil } from '../api';
import {
  IconHeart, IconPin, IconClock, IconChevron, IconBookmark,
  IconBuilding, IconTeam, IconHardhat, IconLaptop, IconFolder,
} from '../icons';

// One icon per sector, so a tender's category reads at a glance. Keys match
// SECTORS in api.js; anything unmatched falls back to a neutral folder.
const SECTOR_ICON = {
  care: IconHeart,
  facilities: IconBuilding,
  recruitment: IconTeam,
  construction: IconHardhat,
  it: IconLaptop,
  other: IconFolder,
};

// Without onPress the card renders as a plain, non-tappable panel (no chevron),
// used on the Generate screen to show the tender being worked on.

// Deadline label. Amber and red are reserved for genuinely urgent deadlines; a
// comfortable, far-off deadline is shown as plain neutral text (no coloured pill).
function closesLabel(t) {
  const d = daysUntil(t.deadline);
  if (d === null) return null;
  if (d < 0) return { text: 'Closed', tone: 'grey' };
  if (d === 0) return { text: 'Closes today', tone: 'red' };
  if (d === 1) return { text: 'Closes in 1 day', tone: 'red' };
  if (d <= 5) return { text: 'Closes in ' + d + ' days', tone: 'red' };
  if (d <= 14) return { text: 'Closes in ' + d + ' days', tone: 'amber' };
  return { text: 'Closes in ' + d + ' days', tone: 'neutral' };
}

/**
 * One tender, as it appears on Home and Opportunities: a compact row with the
 * sector tag, title, buyer, value and location, all real. Pass onSave (and
 * optionally saved) to show a save-opportunity heart; without it no heart shows,
 * so the card never offers an action the backend does not support.
 */
export default function TenderCard({ tender, onPress, onSave, saved }) {
  const sector = sectorOf(tender);
  const SectorIcon = SECTOR_ICON[sector.key] || IconFolder;
  const closes = closesLabel(tender);
  const value = valueLabel(tender);
  const region = tender.region || tender.location || '';
  const Container = onPress ? TouchableOpacity : View;
  const containerProps = onPress ? { activeOpacity: 0.85, onPress } : {};
  const urgent = closes && (closes.tone === 'red' || closes.tone === 'amber');

  return (
    <Container style={s.card} {...containerProps}>
      <View style={s.body}>
        <View style={s.topRow}>
          <View style={s.tagRow}>
            <View style={s.sectorBadge}><SectorIcon size={12} color={c.teal} /></View>
            <Text style={s.tagText} numberOfLines={1}>{sector.tag}</Text>
          </View>
          {urgent && (
            <View style={[s.pill, closes.tone === 'red' ? s.pillRed : s.pillAmber]}>
              <Text style={[s.pillText, closes.tone === 'red' ? s.pillRedText : s.pillAmberText]}>
                {closes.text}
              </Text>
            </View>
          )}
        </View>

        <Text style={s.title} numberOfLines={2}>{tender.title}</Text>
        {!!(tender.org || tender.organisation) && (
          <Text style={s.org} numberOfLines={1}>{tender.org || tender.organisation}</Text>
        )}

        <View style={s.foot}>
          {!!value && <Text style={s.value}>{value}</Text>}
          {!!value && !!region && <Text style={s.sep}>·</Text>}
          {!!region && (
            <View style={s.footItem}>
              <IconPin size={12} color={c.muted2} />
              <Text style={s.region} numberOfLines={1}>{region}</Text>
            </View>
          )}
          {!urgent && closes && (
            <>
              {(!!value || !!region) && <Text style={s.sep}>·</Text>}
              <View style={s.footItem}>
                <IconClock size={12} color={c.muted2} />
                <Text style={s.region} numberOfLines={1}>{closes.text}</Text>
              </View>
            </>
          )}
        </View>
      </View>

      {onSave ? (
        <TouchableOpacity onPress={onSave} hitSlop={10} accessibilityRole="button" accessibilityLabel={saved ? 'Saved' : 'Save tender'}>
          <IconBookmark size={20} color={saved ? c.teal : c.muted2} fill={saved ? c.teal : 'none'} />
        </TouchableOpacity>
      ) : onPress ? (
        <IconChevron size={16} color={c.muted2} />
      ) : null}
    </Container>
  );
}

const s = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 14, marginBottom: 10 },
  body: { flex: 1 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 7 },
  tagRow: { flexDirection: 'row', alignItems: 'center', gap: 7, flexShrink: 1 },
  sectorBadge: { width: 20, height: 20, borderRadius: 6, backgroundColor: c.tealBg, alignItems: 'center', justifyContent: 'center' },
  tagText: { fontSize: 10, fontWeight: '700', letterSpacing: 0.5, color: c.muted, flexShrink: 1 },
  pill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  pillText: { fontSize: 10, fontWeight: '700' },
  pillRed: { backgroundColor: c.errBg }, pillRedText: { color: c.err },
  pillAmber: { backgroundColor: '#fbf2e2' }, pillAmberText: { color: c.amber },
  title: { fontSize: 16, fontWeight: '600', color: c.navy, lineHeight: 21, marginTop: 6 },
  org: { fontSize: 13, color: c.muted, marginTop: 3 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, flexWrap: 'wrap' },
  value: { fontSize: 14, fontWeight: '700', color: c.navy },
  sep: { fontSize: 13, color: c.muted2, fontWeight: '700' },
  footItem: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  region: { fontSize: 13, color: c.muted, fontWeight: '500' },
});
