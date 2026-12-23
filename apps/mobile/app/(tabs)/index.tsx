import { useQuery } from '@tanstack/react-query';
import { colors, INTEGRATION_MODE_BADGES, layout } from '@avara/ui-tokens';
import React from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../src/context/auth-context';
import { mobileApiRequest } from '../../src/lib/api';

interface AppConfigResponse {
  propertyName: string;
  timezone: string;
  emergency: {
    securityDeskExtension: string;
    lifeSafetyDisclaimer: string;
  };
  featureFlags: {
    smartDoorAccessMode: 'SIMULATED' | 'PHYSICAL_INTEGRATION';
    iotControlMode: 'SIMULATED' | 'PHYSICAL_INTEGRATION';
    cctvMode: 'DEMO_MEDIA' | 'PHYSICAL_INTEGRATION';
  };
}

export default function ResidentHomeScreen() {
  const { user, reloadMe } = useAuth();
  const configQuery = useQuery({
    queryKey: ['app-config'],
    queryFn: () => mobileApiRequest<AppConfigResponse>('/app-config', { auth: false }),
  });

  const units = user?.unitRelationships ?? [];
  const simBadge = INTEGRATION_MODE_BADGES.SIMULATED;
  const demoBadge = INTEGRATION_MODE_BADGES.DEMO_MEDIA;

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={configQuery.isFetching}
            onRefresh={() => {
              void reloadMe();
              void configQuery.refetch();
            }}
          />
        }
      >
        <View style={styles.heroCard}>
          <Text style={styles.heroOverline}>AVARA RESIDENCE · {configQuery.data?.timezone ?? 'Asia/Jakarta'}</Text>
          <Text style={styles.heroName}>Halo, {user?.fullName ?? 'Penghuni'}</Text>
          <Text style={styles.heroRole}>{user?.roles.join(' · ')}</Text>

          <View style={styles.badgeRow}>
            <View style={[styles.badge, { backgroundColor: simBadge.backgroundColor }]}>
              <Text style={[styles.badgeText, { color: simBadge.textColor }]}>
                IOT: {simBadge.label}
              </Text>
            </View>
            <View style={[styles.badge, { backgroundColor: demoBadge.backgroundColor }]}>
              <Text style={[styles.badgeText, { color: demoBadge.textColor }]}>
                CCTV: {demoBadge.label}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Unit Dalam Scope Anda</Text>
          {units.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.mutedText}>
                Belum ada unit terhubung ke akun ini. Hubungi pengelola jika Anda penghuni aktif.
              </Text>
            </View>
          ) : (
            units.map((rel) => (
              <View key={`${rel.unit.id}-${rel.relationshipType}`} style={styles.card}>
                <Text style={styles.cardTitle}>Unit {rel.unit.unitCode}</Text>
                <Text style={styles.mutedText}>
                  {rel.unit.floor.name} · Relasi: {rel.relationshipType}
                </Text>
                <Text style={styles.monoMeta}>Occupancy: {rel.unit.occupancyMode}</Text>
              </View>
            ))
          )}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Keselamatan & Kontak Darurat</Text>
          {configQuery.isLoading ? (
            <ActivityIndicator color={colors.brand.navy900} />
          ) : (
            <View style={styles.warningCard}>
              <Text style={styles.warningTitle}>
                {configQuery.data?.emergency.securityDeskExtension ?? 'Security Lobby'}
              </Text>
              <Text style={styles.warningBody}>
                {configQuery.data?.emergency.lifeSafetyDisclaimer ??
                  'Aplikasi ini tidak menggantikan sistem fire alarm maupun jalur evakuasi bangunan.'}
              </Text>
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.neutral.canvas },
  container: { padding: layout.spacing.lg, gap: layout.spacing.lg },
  heroCard: {
    backgroundColor: colors.brand.navy900,
    borderRadius: layout.radius.lg,
    padding: layout.spacing.lg,
    gap: 6,
  },
  heroOverline: { color: colors.brand.gold100, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  heroName: { color: colors.neutral.surface, fontSize: 20, fontWeight: '700' },
  heroRole: { color: '#CBD5E1', fontSize: 13 },
  badgeRow: { flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap' },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: layout.radius.full },
  badgeText: { fontSize: 11, fontWeight: '700' },
  section: { gap: layout.spacing.sm },
  sectionTitle: { color: colors.brand.navy900, fontSize: 15, fontWeight: '700' },
  card: {
    backgroundColor: colors.neutral.surface,
    borderColor: colors.neutral.border,
    borderWidth: 1,
    borderRadius: layout.radius.md,
    padding: layout.spacing.md,
    gap: 4,
  },
  cardTitle: { color: colors.brand.navy900, fontSize: 16, fontWeight: '700' },
  mutedText: { color: colors.neutral.textSecondary, fontSize: 13, lineHeight: 18 },
  monoMeta: { color: colors.brand.gold600, fontSize: 12, fontWeight: '600', marginTop: 2 },
  warningCard: {
    backgroundColor: colors.semantic.dangerBg,
    borderColor: colors.semantic.dangerBorder,
    borderWidth: 1,
    borderRadius: layout.radius.md,
    padding: layout.spacing.md,
    gap: 4,
  },
  warningTitle: { color: colors.semantic.dangerText, fontSize: 13, fontWeight: '700' },
  warningBody: { color: '#7F1D1D', fontSize: 12, lineHeight: 17 },
});
