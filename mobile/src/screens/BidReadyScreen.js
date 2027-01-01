import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Linking } from 'react-native';
import { c } from '../theme';
import { IconChevron, IconMail } from '../icons';

// What the prepared tender pack contains. Wording stays neutral: we do not
// promise completed PSQ/SQ or completed pricing schedules, which the engine does
// not fill in. "Where applicable" reflects that not every tender needs each one.
const PACK = [
  'Draft tender responses',
  'PSQ / SQ draft answers, when available',
];

/**
 * Shown when a real generation has finished. The server writes and emails the
 * full bid and Word documents as the last step of the run, so this screen
 * confirms that rather than showing answer text (the API returns status only).
 *
 * Any expert review is chosen at generate time, and only from the member's free
 * monthly allowance. The app has no paid review path: extra reviews are bought
 * on the desktop account, so there is nothing to request here.
 */
export default function BidReadyScreen({ route }) {
  const tender = (route.params && route.params.tender) || {};
  const bidRef = (route.params && route.params.ref) || '';
  const [packOpen, setPackOpen] = useState(true);

  const authority = tender.org || tender.organisation || '';

  return (
    <View style={s.wrap}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 30 }} showsVerticalScrollIndicator={false}>
        <View style={s.okCircle}><Text style={s.okTick}>✓</Text></View>
        <Text style={s.h1}>Your bid draft is ready.</Text>
        <Text style={s.sub}>Your Cana draft answers have been prepared for review.</Text>

        {/* Bid details */}
        <View style={s.details}>
          <Text style={s.detTitle}>{tender.title || 'Your tender response'}</Text>
          {!!authority && <Text style={s.detAuthority}>{authority}</Text>}
          {!!bidRef && <Text style={s.detRef}>{bidRef}</Text>}
        </View>

        {/* Sent to inbox */}
        <View style={s.sent}>
          <IconMail size={18} color={c.good} />
          <Text style={s.sentText}>
            Your Cana draft Word documents have been emailed to you. Review them before submission.
          </Text>
        </View>

        {/* Your tender pack (collapsible) */}
        <TouchableOpacity style={s.packHead} activeOpacity={0.8} onPress={() => setPackOpen((v) => !v)}>
          <Text style={s.packTitle}>Your tender pack</Text>
          <View style={{ transform: [{ rotate: packOpen ? '90deg' : '0deg' }] }}>
            <IconChevron size={16} color={c.muted2} />
          </View>
        </TouchableOpacity>
        {packOpen && (
          <View style={s.packBody}>
            {PACK.map((item, i) => (
              <View key={i} style={s.packRow}>
                <View style={s.packDot} />
                <Text style={s.packItem}>{item}</Text>
              </View>
            ))}
          </View>
        )}

        <Text style={s.approve}>
          Register and express interest on your own procurement portal account before any applicable deadline. Obtain official forms there, review the draft PSQ, complete pricing and declarations yourself, and check the latest buyer clarifications before submitting.
        </Text>
        {!!tender.submission_portal?.url && <TouchableOpacity style={s.packHead} onPress={() => Linking.openURL(tender.submission_portal.url).catch(() => {})}><Text style={s.packTitle}>Open procurement portal or notice</Text></TouchableOpacity>}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: c.white },
  okCircle: { width: 56, height: 56, borderRadius: 28, backgroundColor: c.goodBg, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginTop: 14 },
  okTick: { fontSize: 24, color: c.good, fontWeight: '800' },
  h1: { fontSize: 23, fontWeight: '700', color: c.navy, textAlign: 'center', marginTop: 14, letterSpacing: -0.3 },
  sub: { fontSize: 14, color: c.muted, textAlign: 'center', marginTop: 6, marginBottom: 20, paddingHorizontal: 16, lineHeight: 20 },

  details: { borderTopWidth: 1, borderBottomWidth: 1, borderColor: c.line2, paddingVertical: 16 },
  detTitle: { fontSize: 18, fontWeight: '700', color: c.navy, letterSpacing: -0.2 },
  detAuthority: { fontSize: 14, color: c.ink, marginTop: 5 },
  detRef: { fontSize: 12.5, color: c.muted2, fontWeight: '700', letterSpacing: 0.3, marginTop: 4 },

  sent: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, backgroundColor: c.goodBg, borderRadius: 12, padding: 14, marginTop: 16 },
  sentText: { flex: 1, fontSize: 13.5, color: c.ink, lineHeight: 19 },

  packHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 14, marginTop: 12 },
  packTitle: { fontSize: 15, fontWeight: '600', color: c.navy },
  packBody: { borderWidth: 1, borderColor: c.line, borderTopWidth: 0, borderBottomLeftRadius: 12, borderBottomRightRadius: 12, marginTop: -12, paddingTop: 12, paddingHorizontal: 14, paddingBottom: 6 },
  packRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7 },
  packDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: c.teal },
  packItem: { fontSize: 13.5, color: c.ink, flex: 1 },

  approve: { fontSize: 12.5, color: c.muted, lineHeight: 18, marginTop: 14, textAlign: 'center' },
});

