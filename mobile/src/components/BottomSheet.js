import React from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { c } from '../theme';

/**
 * A native-style bottom sheet: a rounded panel that slides up over the current
 * screen with a dimmed backdrop. Used for short forms, selections and
 * confirmations instead of pushing a whole new page. Tapping the backdrop or
 * pressing back closes it.
 */
export default function BottomSheet({ visible, onClose, title, subtitle, children }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={s.overlay}>
        <TouchableOpacity style={s.backdrop} activeOpacity={1} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 14) + 8 }]}>
          <View style={s.handle} />
          {!!title && <Text style={s.title}>{title}</Text>}
          {!!subtitle && <Text style={s.subtitle}>{subtitle}</Text>}
          <View style={{ marginTop: title || subtitle ? 16 : 4 }}>{children}</View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(11,29,48,0.5)' },
  sheet: { backgroundColor: c.white, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 18, paddingTop: 10 },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: c.line, alignSelf: 'center', marginBottom: 16 },
  title: { fontSize: 19, fontWeight: '700', color: c.navy, letterSpacing: -0.3 },
  subtitle: { fontSize: 13.5, color: c.muted, marginTop: 4, lineHeight: 19 },
});
