import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Alert, Linking } from 'react-native';
import { c } from '../theme';
import TopBar from '../components/TopBar';
import { supabase, useAuth } from '../auth';
import { IconBuilding, IconHelp, IconSignOut, IconChevron } from '../icons';

const HELP_EMAIL = 'hello@getcana.co.uk';

function initialsOf(email, meta) {
  const first = (meta && (meta.first_name || meta.firstName)) || '';
  const last = (meta && (meta.last_name || meta.lastName)) || '';
  if (first) return (first.charAt(0) + (last.charAt(0) || '')).toUpperCase();
  return (email || '?').charAt(0).toUpperCase();
}

function Row({ icon: Icon, label, onPress, danger, last }) {
  return (
    <TouchableOpacity style={[s.row, !last && s.rowBorder]} activeOpacity={0.75} onPress={onPress}>
      <View style={s.rowIcon}><Icon size={18} color={danger ? c.err : c.navy} /></View>
      <View style={{ flex: 1 }}>
        <Text style={[s.rowLabel, danger && { color: c.err }]}>{label}</Text>
      </View>
      {!danger && <IconChevron size={16} color={c.muted2} />}
    </TouchableOpacity>
  );
}

export default function ProfileScreen({ navigation }) {
  const { session } = useAuth();
  const user = (session && session.user) || {};
  const meta = user.user_metadata || {};

  const email = (url) => Linking.openURL(url).catch(() => Alert.alert('Could not open', 'Please email ' + HELP_EMAIL));

  function signOut() {
    Alert.alert('Sign out', 'You will need your password to get back in.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => supabase.auth.signOut() },
    ]);
  }

  return (
    <View style={s.wrap}>
      <TopBar brand initials={initialsOf(user.email, meta)} onBell={() => navigation.getParent()?.navigate('Ongoing')} />

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 30 }} showsVerticalScrollIndicator={false}>
        <Text style={s.h1}>More</Text>
        <Text style={s.sub}>Your company profile and support.</Text>

        {/* Company profile. Everything else (billing, reviews, alerts, team) is
            handled on the desktop site, so it is not shown in the app. */}
        <TouchableOpacity style={s.memCard} activeOpacity={0.9} onPress={() => navigation.navigate('CompanyProfile')}>
          <View style={s.avatar}><IconBuilding size={20} color="#fff" /></View>
          <View style={{ flex: 1 }}>
            <Text style={s.memName}>Company profile</Text>
            <Text style={s.memSub}>Details Cana uses to write bids</Text>
          </View>
          <IconChevron size={18} color="rgba(255,255,255,0.5)" />
        </TouchableOpacity>

        <Text style={s.section}>HELP &amp; SUPPORT</Text>
        <View style={s.group}>
          <Row icon={IconHelp} label="Help & support" onPress={() => email('mailto:' + HELP_EMAIL + '?subject=' + encodeURIComponent('Help with Cana Bids'))} last />
        </View>

        <View style={[s.group, { marginTop: 12 }]}>
          <Row icon={IconSignOut} label="Sign out" danger onPress={signOut} last />
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: c.bg },
  h1: { fontSize: 25, fontWeight: '700', color: c.navy, letterSpacing: -0.4, marginTop: 2 },
  sub: { fontSize: 14, color: c.muted, marginTop: 6, lineHeight: 20 },

  memCard: { flexDirection: 'row', alignItems: 'center', gap: 13, backgroundColor: c.navy, borderRadius: 14, padding: 16, marginTop: 16 },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  memName: { fontSize: 16, fontWeight: '700', color: '#fff' },
  memSub: { fontSize: 13, color: 'rgba(255,255,255,0.65)', marginTop: 2 },

  section: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.8, color: c.muted2, marginTop: 24, marginBottom: 9, marginLeft: 2 },
  group: { backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 12, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingHorizontal: 14, paddingVertical: 14 },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: c.line2 },
  rowIcon: { width: 32, height: 32, borderRadius: 9, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center' },
  rowLabel: { fontSize: 15, fontWeight: '600', color: c.navy },
});
