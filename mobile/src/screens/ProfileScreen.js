import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Alert, Linking } from 'react-native';
import { c } from '../theme';
import TopBar from '../components/TopBar';
import { supabase, useAuth } from '../auth';
import { IconHelp, IconBook, IconDoc, IconMail, IconSignOut, IconChevron } from '../icons';

const WEB = 'https://getcana.co.uk';
const HELP_EMAIL = 'hello@getcana.co.uk';

function initialsOf(email, meta) {
  const first = (meta && (meta.first_name || meta.firstName)) || '';
  const last = (meta && (meta.last_name || meta.lastName)) || '';
  if (first) return (first.charAt(0) + (last.charAt(0) || '')).toUpperCase();
  return (email || '?').charAt(0).toUpperCase();
}

function fullName(email, meta) {
  const first = (meta && (meta.first_name || meta.firstName)) || '';
  const last = (meta && (meta.last_name || meta.lastName)) || '';
  const name = (first + ' ' + last).trim();
  return name || (email ? email.split('@')[0] : 'Your account');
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

  const openWeb = (path) => Linking.openURL(WEB + (path || '')).catch(() => {});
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
        <Text style={s.sub}>Your membership and support.</Text>

        {/* Membership card. Tier is Cana Gold for every member (the platform is
            membership-only, Gold the single tier). Details open the membership
            summary; changes and billing are handled on the desktop site. */}
        <TouchableOpacity style={s.memCard} activeOpacity={0.9} onPress={() => navigation.navigate('PlanBilling')}>
          <View style={s.memTop}>
            <View style={s.avatar}><Text style={s.avatarText}>{initialsOf(user.email, meta)}</Text></View>
            <View style={{ flex: 1 }}>
              <Text style={s.memName} numberOfLines={1}>{fullName(user.email, meta)}</Text>
              {!!user.email && <Text style={s.memEmail} numberOfLines={1}>{user.email}</Text>}
            </View>
          </View>
          <View style={s.memFoot}>
            <View style={s.memTier}>
              <View style={s.tierDot} />
              <Text style={s.memTierText}>Cana Gold membership</Text>
            </View>
            <Text style={s.memLink}>View details</Text>
          </View>
        </TouchableOpacity>

        <Text style={s.section}>HELP &amp; SUPPORT</Text>
        <View style={s.group}>
          <Row icon={IconHelp} label="Help & support" onPress={() => email('mailto:' + HELP_EMAIL + '?subject=' + encodeURIComponent('Help with Cana Bids'))} />
          <Row icon={IconBook} label="How Cana works" onPress={() => openWeb('')} />
          <Row icon={IconDoc} label="Terms & privacy" onPress={() => openWeb('/privacy.html')} />
          <Row icon={IconMail} label="Contact Cana" onPress={() => email('mailto:' + HELP_EMAIL)} last />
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

  memCard: { backgroundColor: c.navy, borderRadius: 14, padding: 16, marginTop: 16 },
  memTop: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 17, fontWeight: '700', color: '#fff' },
  memName: { fontSize: 17, fontWeight: '700', color: '#fff' },
  memEmail: { fontSize: 13, color: 'rgba(255,255,255,0.65)', marginTop: 2 },
  memFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.12)' },
  memTier: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tierDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: c.teal },
  memTierText: { fontSize: 13, fontWeight: '600', color: '#fff' },
  memLink: { fontSize: 13, fontWeight: '700', color: c.teal },

  section: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.8, color: c.muted2, marginTop: 24, marginBottom: 9, marginLeft: 2 },
  group: { backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 12, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingHorizontal: 14, paddingVertical: 14 },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: c.line2 },
  rowIcon: { width: 32, height: 32, borderRadius: 9, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center' },
  rowLabel: { fontSize: 15, fontWeight: '600', color: c.navy },
});
