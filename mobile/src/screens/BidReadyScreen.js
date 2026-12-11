import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Modal, Alert, ActivityIndicator } from 'react-native';
import { c } from '../theme';
import { useAuth } from '../auth';
import { requestReview } from '../api';
import { IconChevron, IconMail, IconReview } from '../icons';

const REVIEW_OPTIONS = [
  { key: 'full', title: 'Full tender review', body: 'A Cana expert reviews your whole bid.' },
  { key: 'response', title: 'Response review', body: 'An expert reviews a specific response or section.' },
];

// What the prepared tender pack contains. Wording stays neutral: we do not
// promise completed PSQ/SQ or completed pricing schedules, which the engine does
// not fill in. "Where applicable" reflects that not every tender needs each one.
const PACK = [
  'Draft tender responses',
  'ITT and service specification',
  'PSQ / SQ documentation, where applicable',
  'Pricing documentation, where applicable',
  'Supporting documents and appendices',
];

/**
 * Shown when a real generation has finished. The server writes and emails the
 * full bid and Word documents as the last step of the run, so this screen
 * confirms that rather than showing answer text (the API returns status only).
 */
export default function BidReadyScreen({ route }) {
  const tender = (route.params && route.params.tender) || {};
  const bidRef = (route.params && route.params.ref) || '';
  const { session } = useAuth();
  const token = (session && session.access_token) || '';

  const [requested, setRequested] = useState((route.params && route.params.requestedReview) || null);
  const [picking, setPicking] = useState(false);
  const [sending, setSending] = useState(false);
  const [packOpen, setPackOpen] = useState(true);

  const reviewLabel = requested === 'full' ? 'Full tender review' : 'Response review';
  const authority = tender.org || tender.organisation || '';

  function send(type) {
    setPicking(false);
    setSending(true);
    requestReview(token, { review_type: type, tender_id: tender.id, tender_title: tender.title })
      .then((res) => {
        setRequested(type);
        if (res && res.message) Alert.alert('Review requested', res.message);
      })
      .catch(() => {
        Alert.alert('Could not request the review', 'Please try again, or email hello@getcana.co.uk and we will sort it out.');
      })
      .finally(() => setSending(false));
  }

  return (
    <View style={s.wrap}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 30 }} showsVerticalScrollIndicator={false}>
        <View style={s.okCircle}><Text style={s.okTick}>✓</Text></View>
        <Text style={s.h1}>Your bid draft is ready.</Text>
        <Text style={s.sub}>Your tender pack has been prepared and is available for review.</Text>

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
            The full bid and your Word documents have been emailed to you, ready to review and submit.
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
          All generated documents must be reviewed and approved by your organisation before submission.
        </Text>

        {!!requested && (
          <View style={s.review}>
            <Text style={s.reviewTitle}>{reviewLabel} requested</Text>
            <Text style={s.reviewBody}>
              Added to your account. We will confirm the cost by email, then a Cana expert gets started and sends your review across.
            </Text>
          </View>
        )}
      </ScrollView>

      {!requested && (
        <View style={s.footer}>
          <TouchableOpacity
            style={s.ghost}
            activeOpacity={0.85}
            onPress={() => setPicking(true)}
            disabled={sending}
          >
            {sending
              ? <ActivityIndicator color={c.navy} />
              : (
                <>
                  <IconReview size={18} color={c.navy} />
                  <Text style={s.ghostText}>Request an expert review</Text>
                </>
              )}
          </TouchableOpacity>
        </View>
      )}

      <Modal visible={picking} transparent animationType="slide" onRequestClose={() => setPicking(false)}>
        <View style={s.sheetOverlay}>
          <TouchableOpacity style={s.sheetBackdrop} activeOpacity={1} onPress={() => setPicking(false)} />
          <View style={s.sheet}>
            <View style={s.sheetHandle} />
            <Text style={s.sheetTitle}>Request an expert review</Text>
            <Text style={s.sheetSub}>Choose a review and we will confirm the cost by email before we start.</Text>

            {REVIEW_OPTIONS.map((opt) => (
              <TouchableOpacity key={opt.key} style={s.revRow} activeOpacity={0.85} onPress={() => send(opt.key)}>
                <View style={{ flex: 1 }}>
                  <Text style={s.revTitle}>{opt.title}</Text>
                  <Text style={s.revBody}>{opt.body}</Text>
                </View>
                <View style={s.revReq}><Text style={s.revReqText}>Request</Text></View>
              </TouchableOpacity>
            ))}

            <TouchableOpacity style={s.sheetCancel} activeOpacity={0.7} onPress={() => setPicking(false)}>
              <Text style={s.sheetCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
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

  review: { backgroundColor: c.tealBg, borderRadius: 12, padding: 16, marginTop: 14 },
  reviewTitle: { fontSize: 15, fontWeight: '700', color: c.navy },
  reviewBody: { fontSize: 13.5, color: c.ink, marginTop: 5, lineHeight: 20 },

  footer: { padding: 16, borderTopWidth: 1, borderTopColor: c.line2 },
  ghost: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, borderWidth: 1, borderColor: c.line, borderRadius: 10, paddingVertical: 15 },
  ghostText: { fontSize: 15, fontWeight: '700', color: c.navy },

  sheetOverlay: { flex: 1, justifyContent: 'flex-end' },
  sheetBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(11,29,48,0.5)' },
  sheet: { backgroundColor: c.white, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 18, paddingTop: 8, paddingBottom: 28 },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: c.line, alignSelf: 'center', marginBottom: 14 },
  sheetTitle: { fontSize: 19, fontWeight: '700', color: c.navy, letterSpacing: -0.3 },
  sheetSub: { fontSize: 13.5, color: c.muted, marginTop: 4, marginBottom: 14, lineHeight: 19 },
  revRow: { flexDirection: 'row', alignItems: 'center', gap: 11, borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 14, marginBottom: 10 },
  revTitle: { fontSize: 15, fontWeight: '600', color: c.navy },
  revBody: { fontSize: 13, color: c.muted, marginTop: 3, lineHeight: 18 },
  revReq: { backgroundColor: c.tealBg, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 5 },
  revReqText: { fontSize: 11, fontWeight: '700', color: c.teal },
  sheetCancel: { paddingVertical: 12, alignItems: 'center', marginTop: 4 },
  sheetCancelText: { fontSize: 14, fontWeight: '600', color: c.muted },
});
