import { colors, INTEGRATION_MODE_BADGES, layout } from '@avara/ui-tokens';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export default function ServicesTabScreen() {
  const planned = INTEGRATION_MODE_BADGES.PLANNED;
  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.card}>
        <View style={[styles.badge, { backgroundColor: planned.backgroundColor }]}>
          <Text style={[styles.badgeText, { color: planned.textColor }]}>
            {planned.label} · FASE 5 & 6
          </Text>
        </View>
        <Text style={styles.title}>Building Services</Text>
        <Text style={styles.body}>
          Maintenance Tickets, Package QR Pickup, Visitor Invitations, Facility Booking, Private Unit CCTV (Demo Mode), dan Billing akan diaktifkan pada Fase 5 & 6.
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.neutral.canvas, padding: layout.spacing.lg },
  card: {
    backgroundColor: colors.neutral.surface,
    borderColor: colors.neutral.border,
    borderWidth: 1,
    borderRadius: layout.radius.lg,
    padding: layout.spacing.lg,
    gap: 8,
  },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  title: { color: colors.brand.navy900, fontSize: 18, fontWeight: '700' },
  body: { color: colors.neutral.textSecondary, fontSize: 13, lineHeight: 19 },
});
