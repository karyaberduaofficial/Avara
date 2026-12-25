import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, INTEGRATION_MODE_BADGES, layout } from '@avara/ui-tokens';
import { useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  ImageBackground,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../src/context/auth-context';
import { mobileApiRequest } from '../../src/lib/api';
import { useScreenLiveSync } from '../../src/lib/use-live-sync';

const HERO_RESIDENCE_IMG = require('../../assets/images/hero-residence.jpg');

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

interface PackageLite {
  id: string;
  courier: string;
  recipientName: string;
  status: string;
}

interface BookingLite {
  id: string;
  startsAt: string;
  status: string;
  facility: { name: string };
}

interface NotificationLite {
  id: string;
  title: string;
  body: string;
  readAt: string | null;
}

interface DeviceLite {
  id: string;
  lifecycleStatus: string;
  latestState: Record<string, unknown>;
}

interface AccessPointLite {
  id: string;
  code: string;
  name: string;
}

function getGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 11) return 'Selamat Pagi';
  if (hr < 15) return 'Selamat Siang';
  if (hr < 18) return 'Selamat Sore';
  return 'Selamat Malam';
}

function getInitials(name?: string): string {
  if (!name) return 'AV';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.length > 1
    ? `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase()
    : parts[0]!.slice(0, 2).toUpperCase();
}

export default function ResidentHomeScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { user, reloadMe } = useAuth();
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const units = user?.unitRelationships ?? [];
  const primaryRel = units[0];
  const primaryUnitId = primaryRel?.unit.id;

  const { refetchInterval } = useScreenLiveSync(
    useCallback(() => {
      void qc.invalidateQueries({ queryKey: ['home-unit-devices'] });
      void qc.invalidateQueries({ queryKey: ['home-access-points'] });
      void qc.invalidateQueries({ queryKey: ['home-packages'] });
      void qc.invalidateQueries({ queryKey: ['home-bookings'] });
      void qc.invalidateQueries({ queryKey: ['home-notifications'] });
    }, [qc]),
  );

  const configQuery = useQuery({
    queryKey: ['app-config'],
    queryFn: () => mobileApiRequest<AppConfigResponse>('/app-config', { auth: false }),
  });

  const devicesQuery = useQuery({
    queryKey: ['home-unit-devices', primaryUnitId],
    queryFn: () => mobileApiRequest<DeviceLite[]>(`/units/${primaryUnitId}/devices`),
    enabled: Boolean(primaryUnitId),
    refetchInterval,
  });

  const accessQuery = useQuery({
    queryKey: ['home-access-points'],
    queryFn: () => mobileApiRequest<AccessPointLite[]>('/access/points'),
    enabled: Boolean(user),
    refetchInterval,
  });

  const packagesQuery = useQuery({
    queryKey: ['home-packages'],
    queryFn: () => mobileApiRequest<PackageLite[]>('/packages'),
    enabled: Boolean(user),
    refetchInterval,
  });

  const bookingsQuery = useQuery({
    queryKey: ['home-bookings'],
    queryFn: () => mobileApiRequest<BookingLite[]>('/facility-bookings'),
    enabled: Boolean(user),
    refetchInterval,
  });

  const notifQuery = useQuery({
    queryKey: ['home-notifications'],
    queryFn: () =>
      mobileApiRequest<{ items: NotificationLite[]; unreadCount: number }>('/notifications'),
    enabled: Boolean(user),
    refetchInterval,
  });

  const waitingPackages = (packagesQuery.data ?? []).filter(
    (p) => p.status !== 'PICKED_UP' && p.status !== 'RETURNED',
  );
  const upcomingBooking = (bookingsQuery.data ?? []).find(
    (b) => b.status === 'CONFIRMED' || b.status === 'PENDING',
  );
  const latestNotif = notifQuery.data?.items[0];
  const activeDevicesCount = (devicesQuery.data ?? []).filter(
    (d) => d.lifecycleStatus === 'ONLINE' && d.latestState?.power === true,
  ).length;
  const totalDevicesCount = devicesQuery.data?.length ?? 0;

  const simBadge = INTEGRATION_MODE_BADGES.SIMULATED;
  const demoBadge = INTEGRATION_MODE_BADGES.DEMO_MEDIA;

  const refreshAll = async () => {
    setManualRefreshing(true);
    try {
      await Promise.all([
        reloadMe(),
        configQuery.refetch(),
        devicesQuery.refetch(),
        accessQuery.refetch(),
        packagesQuery.refetch(),
        bookingsQuery.refetch(),
        notifQuery.refetch(),
      ]);
    } finally {
      setManualRefreshing(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl refreshing={manualRefreshing} onRefresh={() => void refreshAll()} />
        }
      >
        {/* Top Greeting Header */}
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.greetingOverline}>
              {getGreeting()} · {configQuery.data?.propertyName ?? 'AVARA Residence'}
            </Text>
            <Text style={styles.greetingName} numberOfLines={1}>
              {user?.fullName ?? 'Penghuni AVARA'}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Buka profil"
            onPress={() => router.push('/(tabs)/profile')}
            style={styles.avatarBtn}
          >
            <Text style={styles.avatarText}>{getInitials(user?.fullName)}</Text>
          </Pressable>
        </View>

        {/* Signature Apartment Hero Card */}
        <ImageBackground
          source={HERO_RESIDENCE_IMG}
          style={styles.unitHero}
          imageStyle={styles.unitHeroImg}
        >
          <View style={styles.unitHeroScrim}>
            <View style={styles.rowBetween}>
              <View style={styles.goldPill}>
                <Ionicons name="sparkles" size={12} color={colors.brand.gold200} />
                <Text style={styles.goldPillText}>
                  {primaryRel
                    ? `UNIT ${primaryRel.unit.unitCode} · ${primaryRel.unit.floor.name}`
                    : 'AVARA RESIDENCE'}
                </Text>
              </View>
              <Text style={styles.roleTag}>{user?.roles[0] ?? 'RESIDENT'}</Text>
            </View>

            <View style={styles.heroFooter}>
              <View style={{ flex: 1 }}>
                <Text style={styles.heroUnitHeading}>
                  {primaryRel
                    ? `Hunian Unit ${primaryRel.unit.unitCode}`
                    : 'Ekosistem Hunian Pintar'}
                </Text>
                <Text style={styles.heroUnitSub}>
                  {primaryRel
                    ? `Okupansi: ${primaryRel.unit.occupancyMode} · Relasi ${primaryRel.relationshipType}`
                    : 'Belum ada unit terhubung ke akun Anda.'}
                </Text>
              </View>
              <Pressable
                onPress={() => router.push('/(tabs)/access')}
                style={styles.heroUnlockPill}
              >
                <Ionicons name="qr-code" size={16} color={colors.brand.navy900} />
                <Text style={styles.heroUnlockText}>QR Akses</Text>
              </Pressable>
            </View>
          </View>
        </ImageBackground>

        {/* Asymmetric Live Status Bento Row (Smart Home + Smart Access) */}
        <View style={styles.bentoRow}>
          <Pressable
            onPress={() => router.push('/(tabs)/devices')}
            style={[styles.bentoTile, styles.bentoDark]}
          >
            <View style={styles.bentoIconDark}>
              <Ionicons name="bulb" size={18} color={colors.brand.gold500} />
            </View>
            <Text style={styles.bentoLabelLight}>Smart Home</Text>
            <Text style={styles.bentoValueLight}>
              {totalDevicesCount > 0 ? `${activeDevicesCount}/${totalDevicesCount} Aktif` : 'Siap'}
            </Text>
            <Text style={styles.bentoMetaLight}>Kontrol lampu, AC &amp; scene</Text>
          </Pressable>

          <Pressable onPress={() => router.push('/(tabs)/access')} style={styles.bentoTile}>
            <View style={styles.bentoIconGold}>
              <Ionicons name="shield-checkmark" size={18} color={colors.brand.gold600} />
            </View>
            <Text style={styles.bentoLabel}>Smart Access</Text>
            <Text style={styles.bentoValue}>
              {(accessQuery.data?.length ?? 0)} Pintu
            </Text>
            <Text style={styles.bentoMeta}>Dynamic QR &amp; NFC aktif</Text>
          </Pressable>
        </View>

        {/* Quick Actions Bar */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Aksi Cepat</Text>
          <View style={styles.quickGrid}>
            {[
              {
                label: 'Buka Pintu',
                icon: 'key-outline' as const,
                onPress: () => router.push('/(tabs)/access'),
              },
              {
                label: 'Ruangan',
                icon: 'thermometer-outline' as const,
                onPress: () => router.push('/(tabs)/devices'),
              },
              {
                label: 'Paket & Tamu',
                icon: 'cube-outline' as const,
                onPress: () => router.push('/(tabs)/services'),
              },
              {
                label: 'Keluarga',
                icon: 'people-outline' as const,
                onPress: () => router.push('/(tabs)/profile'),
              },
            ].map((item) => (
              <Pressable
                key={item.label}
                onPress={item.onPress}
                style={({ pressed }) => [styles.quickBtn, pressed && styles.pressed]}
              >
                <View style={styles.quickIconCircle}>
                  <Ionicons name={item.icon} size={20} color={colors.brand.navy900} />
                </View>
                <Text style={styles.quickLabel}>{item.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Waiting Packages Highlight */}
        <Pressable
          onPress={() => router.push('/(tabs)/services')}
          style={[
            styles.card,
            waitingPackages.length > 0 && { borderColor: colors.brand.gold200, backgroundColor: '#FFFDF8' },
          ]}
        >
          <View style={styles.rowBetween}>
            <View style={styles.cardHeaderLeft}>
              <View style={styles.iconTintGold}>
                <Ionicons name="cube" size={18} color={colors.brand.gold600} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>Paket Menunggu di Resepsionis</Text>
                <Text style={styles.mutedText}>
                  {waitingPackages.length > 0
                    ? `${waitingPackages.length} paket (${waitingPackages[0]!.courier}) siap diambil dengan QR.`
                    : 'Tidak ada paket menunggu saat ini.'}
                </Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.neutral.textMuted} />
          </View>
        </Pressable>

        {/* Upcoming Facility Booking & Latest Notification */}
        <View style={styles.bentoRow}>
          <Pressable
            onPress={() => router.push('/(tabs)/services')}
            style={[styles.card, { flex: 1 }]}
          >
            <Ionicons name="calendar-outline" size={18} color={colors.brand.gold600} />
            <Text style={styles.smallCardTitle}>Reservasi Fasilitas</Text>
            <Text style={styles.mutedText} numberOfLines={2}>
              {upcomingBooking
                ? `${upcomingBooking.facility.name} (${upcomingBooking.status})`
                : 'Belum ada jadwal aktif. Pesan ruang rapat atau sky lounge.'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => router.push('/(tabs)/services')}
            style={[styles.card, { flex: 1 }]}
          >
            <View style={styles.rowBetween}>
              <Ionicons name="notifications-outline" size={18} color={colors.brand.navy900} />
              {(notifQuery.data?.unreadCount ?? 0) > 0 ? (
                <View style={styles.unreadDot}>
                  <Text style={styles.unreadDotText}>{notifQuery.data?.unreadCount}</Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.smallCardTitle}>Notifikasi Terbaru</Text>
            <Text style={styles.mutedText} numberOfLines={2}>
              {latestNotif ? latestNotif.title : 'Semua pemberitahuan sudah dibaca.'}
            </Text>
          </Pressable>
        </View>

        {/* Honest Integration Modes & Emergency Disclaimer */}
        <View style={styles.section}>
          <View style={styles.badgeRow}>
            <View style={[styles.modePill, { backgroundColor: simBadge.backgroundColor }]}>
              <Text style={[styles.modePillText, { color: simBadge.textColor }]}>
                IOT: {simBadge.label}
              </Text>
            </View>
            <View style={[styles.modePill, { backgroundColor: demoBadge.backgroundColor }]}>
              <Text style={[styles.modePillText, { color: demoBadge.textColor }]}>
                CCTV: {demoBadge.label}
              </Text>
            </View>
          </View>

          {configQuery.isLoading ? (
            <ActivityIndicator color={colors.brand.navy900} />
          ) : (
            <View style={styles.warningCard}>
              <View style={styles.cardHeaderLeft}>
                <Ionicons name="warning" size={18} color={colors.semantic.dangerText} />
                <Text style={styles.warningTitle}>
                  {configQuery.data?.emergency.securityDeskExtension ?? 'Ext. 911 — Pos Keamanan'}
                </Text>
              </View>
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
  container: { padding: layout.spacing.lg, gap: 16, paddingBottom: 32 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  greetingOverline: {
    color: colors.brand.gold600,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
  },
  greetingName: { color: colors.brand.navy900, fontSize: 22, fontWeight: '800', marginTop: 2 },
  avatarBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.brand.navy900,
    borderWidth: 1.5,
    borderColor: colors.brand.gold500,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: colors.brand.gold100, fontSize: 14, fontWeight: '700' },
  unitHero: {
    height: 196,
    borderRadius: layout.radius.xl,
    overflow: 'hidden',
    backgroundColor: colors.brand.navy950,
  },
  unitHeroImg: { borderRadius: layout.radius.xl },
  unitHeroScrim: {
    flex: 1,
    backgroundColor: 'rgba(9, 19, 37, 0.58)',
    padding: 18,
    justifyContent: 'space-between',
  },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  goldPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(15, 30, 54, 0.82)',
    borderColor: 'rgba(197, 164, 109, 0.45)',
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  goldPillText: { color: colors.brand.gold100, fontSize: 10, fontWeight: '700', letterSpacing: 0.8 },
  roleTag: { color: '#E2E8F0', fontSize: 10, fontWeight: '700', letterSpacing: 0.6 },
  heroFooter: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 },
  heroUnitHeading: { color: '#FFFFFF', fontSize: 20, fontWeight: '800' },
  heroUnitSub: { color: '#CBD5E1', fontSize: 12, marginTop: 2 },
  heroUnlockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.brand.gold100,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
  },
  heroUnlockText: { color: colors.brand.navy900, fontSize: 12, fontWeight: '800' },
  bentoRow: { flexDirection: 'row', gap: 12 },
  bentoTile: {
    flex: 1,
    backgroundColor: colors.neutral.surface,
    borderColor: colors.neutral.border,
    borderWidth: 1,
    borderRadius: layout.radius.lg,
    padding: 16,
    gap: 4,
  },
  bentoDark: {
    backgroundColor: colors.brand.navy900,
    borderColor: colors.brand.navy800,
  },
  bentoIconDark: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  bentoIconGold: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.brand.gold100,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  bentoLabelLight: { color: colors.brand.gold200, fontSize: 11, fontWeight: '700' },
  bentoValueLight: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  bentoMetaLight: { color: '#CBD5E1', fontSize: 11 },
  bentoLabel: { color: colors.neutral.textMuted, fontSize: 11, fontWeight: '700' },
  bentoValue: { color: colors.brand.navy900, fontSize: 18, fontWeight: '800' },
  bentoMeta: { color: colors.neutral.textSecondary, fontSize: 11 },
  section: { gap: 10 },
  sectionTitle: { color: colors.brand.navy900, fontSize: 14, fontWeight: '800', letterSpacing: 0.2 },
  quickGrid: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  quickBtn: {
    flex: 1,
    backgroundColor: colors.neutral.surface,
    borderColor: colors.neutral.border,
    borderWidth: 1,
    borderRadius: layout.radius.lg,
    paddingVertical: 14,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 8,
  },
  quickIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.neutral.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickLabel: { color: colors.brand.navy900, fontSize: 11, fontWeight: '700', textAlign: 'center' },
  pressed: { opacity: 0.85 },
  card: {
    backgroundColor: colors.neutral.surface,
    borderColor: colors.neutral.border,
    borderWidth: 1,
    borderRadius: layout.radius.lg,
    padding: 15,
    gap: 6,
  },
  cardHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  iconTintGold: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: colors.brand.gold100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { color: colors.brand.navy900, fontSize: 14, fontWeight: '700' },
  smallCardTitle: { color: colors.brand.navy900, fontSize: 13, fontWeight: '700', marginTop: 2 },
  mutedText: { color: colors.neutral.textSecondary, fontSize: 12, lineHeight: 17 },
  unreadDot: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.semantic.dangerText,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  unreadDotText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  badgeRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  modePill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  modePillText: { fontSize: 10, fontWeight: '700' },
  warningCard: {
    backgroundColor: colors.semantic.dangerBg,
    borderColor: colors.semantic.dangerBorder,
    borderWidth: 1,
    borderRadius: layout.radius.lg,
    padding: 14,
    gap: 6,
  },
  warningTitle: { color: colors.semantic.dangerText, fontSize: 13, fontWeight: '800', flex: 1 },
  warningBody: { color: '#7F1D1D', fontSize: 12, lineHeight: 17 },
});
