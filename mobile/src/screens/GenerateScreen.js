import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { c } from '../theme';
import ScreenHeader from '../components/ScreenHeader';
import { IconFilePlus, IconSend, IconChevron, IconShield } from '../icons';

/**
 * Generate a bid: the one place a bid starts. Two routes, both into existing
 * screens, nothing duplicated:
 *  - a listed tender -> the tender list (Opportunities) in this stack
 *  - an external tender -> the S.A.T request screen in this stack
 */
export default function GenerateScreen({ navigation }) {
  const openTab = (name) => navigation.getParent()?.navigate(name);

  return (
    <View style={s.wrap}>
      <ScreenHeader title="Generate a bid" subtitle="How would you like to start?" onBell={() => openTab('Ongoing')} />

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 28 }} showsVerticalScrollIndicator={false}>
        <TouchableOpacity style={s.card} activeOpacity={0.9} onPress={() => navigation.navigate('Opportunities')}>
          <View style={s.iconNavy}><IconFilePlus size={22} color="#fff" /></View>
          <View style={s.cardBody}>
            <Text style={s.cardTitle}>Generate from a listed tender</Text>
            <Text style={s.cardText}>Browse live opportunities and generate a bid from one.</Text>
          </View>
          <IconChevron size={18} color={c.muted2} />
        </TouchableOpacity>

        <TouchableOpacity style={s.card} activeOpacity={0.9} onPress={() => navigation.navigate('Sat')}>
          <View style={s.iconTeal}><IconSend size={20} color={c.teal} /></View>
          <View style={s.cardBody}>
            <Text style={s.cardTitle}>Generate from an external tender</Text>
            <Text style={s.cardText}>Send us a tender you found elsewhere and we prepare it.</Text>
          </View>
          <IconChevron size={18} color={c.muted2} />
        </TouchableOpacity>

        <View style={s.note}>
          <IconShield size={15} color={c.muted} />
          <Text style={s.noteText}>Unlimited bid generation and external tender requests are included in your Cana Gold membership.</Text>
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: c.bg },

  card: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 16, marginBottom: 12 },
  iconNavy: { width: 44, height: 44, borderRadius: 11, backgroundColor: c.navy, alignItems: 'center', justifyContent: 'center' },
  iconTeal: { width: 44, height: 44, borderRadius: 11, backgroundColor: c.tealBg, alignItems: 'center', justifyContent: 'center' },
  cardBody: { flex: 1 },
  cardTitle: { fontSize: 15.5, fontWeight: '700', color: c.navy },
  cardText: { fontSize: 13, color: c.muted, marginTop: 4, lineHeight: 18 },

  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, marginTop: 8, paddingHorizontal: 4 },
  noteText: { flex: 1, fontSize: 12.5, color: c.muted, lineHeight: 18 },
});
