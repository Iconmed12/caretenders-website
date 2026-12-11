import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Alert, Linking } from 'react-native';
import { c } from '../theme';
import ScreenHeader from '../components/ScreenHeader';
import { supabase, useAuth } from '../auth';
import {
  IconBuilding, IconTeam, IconCard, IconReview, IconAlerts,
  IconHelp, IconDoc, IconMail, IconSignOut, IconChevron,
} from '../icons';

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

function Row({ icon: Icon, label, sub, onPress, danger, last }) {
  return (
    <TouchableOpacity style={[s.row, !last && s.rowBorder]} activeOpacity={0.7} onPress={onPress}>
      <View style={s.rowIcon}><Icon size={18} color={danger ? c.err : c.navy} /></View>
      <View style={{ flex: 1 }}>
        <Text style={[s.rowLabel, danger && { color: c.err }]}>{label}</Text>
        {!!sub && <Text style={s.rowSub}>{sub}</Text>}
      </View>
      {!danger && <IconChevron size={16} color={c.muted2} />}
    </TouchableOpacity>
  );
}

/**
 * The account area: one place for everything that is not a primary destination.
 * Company profile, team, membership, reviews, notifications and support, as
 * compact rows. Membership restrictions and permissions are unchanged, enforced
 * inside each screen.
 */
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
      <ScreenHeader title="More" subtitle="Your account, team and settings." onBell={() => navigation.getParent()?.navigate('Ongoing')} />

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 30 }} showsVerticalScrollIndicator={false}>
        {/* Who you are, and your membership, in one compact row. */}
        <TouchableOpacity style={s.ident} activeOpacity={0.8} onPress={() => navigation.navigate('PlanBilling')}>
          <View style={s.avatar}><Text style={s.avatarText}>{initialsOf(user.email, meta)}</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={s.identName} numberOfLines={1}>{fullName(user.email, meta)}</Text>
            {!!user.email && <Text style={s.identEmail} numberOfLines={1}>{user.email}</Text>}
          </View>
          <View style={s.goldPill}><Text style={s.goldText}>Cana Gold</Text></View>
        </TouchableOpacity>

        <Text style={s.section}>ACCOUNT</Text>
        <View style={s.group}>
          <Row icon={IconBuilding} label="Company profile" sub="Details Cana uses to write bids" onPress={() => navigation.navigate('CompanyProfile')} />
          <Row icon={IconTeam} label="Team and permissions" onPress={() => navigation.navigate('Team')} />
          <Row icon={IconCard} label="Membership and billing" sub="Cana Gold" onPress={() => navigation.navigate('PlanBilling')} />
          <Row icon={IconReview} label="Reviews and allowance" onPress={() => navigation.navigate('Reviews')} last />
        </View>

        <Text style={s.section}>PREFERENCES</Text>
        <View style={s.group}>
          <Row icon={IconAlerts} label="Notifications" sub="Tender alerts and emails" onPress={() => navigation.navigate('Alerts')} last />
        </View>

        <Text style={s.section}>SUPPORT</Text>
        <View style={s.group}>
          <Row icon={IconHelp} label="Help and support" onPress={() => email('mailto:' + HELP_EMAIL + '?subject=' + encodeURIComponent('Help with Cana Bids'))} />
          <Row icon={IconDoc} label="Terms and privacy" onPress={() => openWeb('/privacy.html')} />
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

  ident: { flexDirection: 'row', alignItems: 'center', gap: 13, backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 14 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.navy, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 16, fontWeight: '700', color: '#fff' },
  identName: { fontSize: 16, fontWeight: '700', color: c.navy },
  identEmail: { fontSize: 13, color: c.muted, marginTop: 2 },
  goldPill: { backgroundColor: c.tealBg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  goldText: { fontSize: 11.5, fontWeight: '700', color: c.teal },

  section: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.8, color: c.muted2, marginTop: 22, marginBottom: 9, marginLeft: 2 },
  group: { backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 12, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingHorizontal: 14, paddingVertical: 13 },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: c.line2 },
  rowIcon: { width: 32, height: 32, borderRadius: 9, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center' },
  rowLabel: { fontSize: 15, fontWeight: '600', color: c.navy },
  rowSub: { fontSize: 12, color: c.muted, marginTop: 2 },
});
