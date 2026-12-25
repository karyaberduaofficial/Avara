import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, DOOR_PROGRESS_LABELS, INTEGRATION_MODE_BADGES, layout } from '@avara/ui-tokens';
import type { DoorCommandProgress } from '@avara/shared-types';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { mobileApiRequest } from '../../src/lib/api';
import { useScreenLiveSync } from '../../src/lib/use-live-sync';

interface AccessPointItem {
  id: string;
  code: string;
  name: string;
  locationLabel: string;
  hasDoorSensor: boolean;
  device: {
    id: string;
    integrationMode: 'SIMULATED' | 'PHYSICAL_INTEGRATION';
    lifecycleStatus: string;
  };
}

interface IssuedQrResponse {
  qrPayload: string;
  expiresAt: string;
  ttlSeconds: number;
  accessPointId: string;
  accessPointName: string;
  controllerDeviceId: string;
  hasDoorSensor: boolean;
  integrationMode: string;
}

interface ValidateQrResponse {
  decision: string;
  progress: DoorCommandProgress;
  hasDoorSensor: boolean;
  honestMessage: string;
  steps: Array<{ key: string; label: string; completed: boolean }>;
}

interface AccessEventItem {
  id: string;
  accessPointName: string;
  decision: string;
  progress: DoorCommandProgress;
  reasonCode: string;
  occurredAt: string;
}

export default function AccessTabScreen() {
  const qc = useQueryClient();
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [selectedApId, setSelectedApId] = useState<string | null>(null);
  const [issuedQr, setIssuedQr] = useState<IssuedQrResponse | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [scanResult, setScanResult] = useState<ValidateQrResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { refetchInterval } = useScreenLiveSync(
    useCallback(() => {
      void qc.invalidateQueries({ queryKey: ['mobile-access-points'] });
      void qc.invalidateQueries({ queryKey: ['mobile-access-events'] });
    }, [qc]),
  );

  const pointsQuery = useQuery({
    queryKey: ['mobile-access-points'],
    queryFn: () => mobileApiRequest<AccessPointItem[]>('/access/points'),
    refetchInterval,
  });

  const eventsQuery = useQuery({
    queryKey: ['mobile-access-events'],
    queryFn: () => mobileApiRequest<AccessEventItem[]>('/access/events?limit=10'),
    refetchInterval,
  });

  const activeAp =
    pointsQuery.data?.find((p) => p.id === selectedApId) ?? pointsQuery.data?.[0] ?? null;

  useEffect(() => {
    if (!issuedQr) {
      setSecondsLeft(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(
        0,
        Math.floor((new Date(issuedQr.expiresAt).getTime() - Date.now()) / 1000),
      );
      setSecondsLeft(rem);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [issuedQr]);

  const issueQrMut = useMutation({
    mutationFn: (apId: string) =>
      mobileApiRequest<IssuedQrResponse>('/access/qr/issue', {
        method: 'POST',
        body: JSON.stringify({ accessPointId: apId, purpose: 'RESIDENT_ENTRY' }),
      }),
    onSuccess: (data) => {
      setErrorMsg(null);
      setScanResult(null);
      setIssuedQr(data);
    },
    onError: (err: Error) => setErrorMsg(err.message),
  });

  const simulateScanMut = useMutation({
    mutationFn: (qr: IssuedQrResponse) =>
      mobileApiRequest<ValidateQrResponse>('/access/qr/validate', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({
          token: qr.qrPayload,
          accessPointId: qr.accessPointId,
          controllerDeviceId: qr.controllerDeviceId,
        }),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setScanResult(res);
      setIssuedQr(null);
      void qc.invalidateQueries({ queryKey: ['mobile-access-events'] });
    },
    onError: (err: Error) => {
      setErrorMsg(err.message);
      void qc.invalidateQueries({ queryKey: ['mobile-access-events'] });
    },
  });

  const simBadge = INTEGRATION_MODE_BADGES.SIMULATED;
  const ttlRatio =
    issuedQr && issuedQr.ttlSeconds > 0
      ? Math.max(0, Math.min(1, secondsLeft / issuedQr.ttlSeconds))
      : 0;

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={manualRefreshing}
            onRefresh={async () => {
              setManualRefreshing(true);
              try {
                await Promise.all([pointsQuery.refetch(), eventsQuery.refetch()]);
              } finally {
                setManualRefreshing(false);
              }
            }}
          />
        }
      >
        <View>
          <Text style={styles.overline}>SMART ACCESS KEY</Text>
          <Text style={styles.screenTitle}>Akses Pintu Pintar</Text>
        </View>

        {errorMsg ? (
          <View style={styles.errorBanner} accessibilityRole="alert">
            <Ionicons name="alert-circle" size={18} color={colors.semantic.dangerText} />
            <Text style={styles.errorText}>{errorMsg}</Text>
          </View>
        ) : null}

        {/* Access Point Selector */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Titik Pintu Tersedia</Text>
          {pointsQuery.isLoading ? (
            <ActivityIndicator color={colors.brand.navy900} />
          ) : (
            <View style={styles.apList}>
              {(pointsQuery.data ?? []).map((ap) => {
                const selected = activeAp?.id === ap.id;
                return (
                  <Pressable
                    key={ap.id}
                    onPress={() => {
                      setSelectedApId(ap.id);
                      setIssuedQr(null);
                      setScanResult(null);
                      setErrorMsg(null);
                    }}
                    style={[styles.apRow, selected && styles.apRowSelected]}
                  >
                    <View style={[styles.apIcon, selected && styles.apIconSelected]}>
                      <Ionicons
                        name={selected ? 'lock-open' : 'lock-closed-outline'}
                        size={18}
                        color={selected ? colors.brand.gold200 : colors.brand.navy900}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.apName}>{ap.name}</Text>
                      <Text style={styles.meta}>
                        {ap.locationLabel} ·{' '}
                        {ap.hasDoorSensor ? 'Sensor Aktif' : 'Tanpa Sensor Pintu'}
                      </Text>
                    </View>
                    <View style={[styles.badge, { backgroundColor: simBadge.backgroundColor }]}>
                      <Text style={[styles.badgeText, { color: simBadge.textColor }]}>
                        {ap.device.integrationMode}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>

        {/* Exclusive Dynamic QR Studio Card */}
        {activeAp ? (
          <View style={styles.qrStudioCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.qrOverline}>DYNAMIC QR PASS · ONE-TIME</Text>
              <View style={styles.statusDotPill}>
                <View style={styles.statusDot} />
                <Text style={styles.statusDotText}>{activeAp.device.lifecycleStatus}</Text>
              </View>
            </View>

            <Text style={styles.qrDoorTitle}>{activeAp.name}</Text>
            <Text style={styles.qrDoorSub}>{activeAp.code} · Opaque Token Tanpa PII</Text>

            {issuedQr && secondsLeft > 0 ? (
              <View style={styles.qrActiveBox}>
                <View style={styles.qrVisualPlate}>
                  <Ionicons name="qr-code" size={92} color={colors.brand.navy900} />
                  <Text style={styles.qrTokenPreview} numberOfLines={2}>
                    {issuedQr.qrPayload}
                  </Text>
                </View>

                {/* Live Countdown Bar */}
                <View style={styles.countdownWrap}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.countdownLabel}>Masa Berlaku Token</Text>
                    <Text style={styles.countdownTime}>
                      00:{String(secondsLeft).padStart(2, '0')}
                    </Text>
                  </View>
                  <View style={styles.progressTrack}>
                    <View style={[styles.progressFill, { width: `${ttlRatio * 100}%` }]} />
                  </View>
                </View>

                <Pressable
                  disabled={simulateScanMut.isPending}
                  onPress={() => simulateScanMut.mutate(issuedQr)}
                  style={({ pressed }) => [styles.goldBtn, pressed && styles.pressed]}
                >
                  <Ionicons name="lock-open" size={18} color={colors.brand.navy900} />
                  <Text style={styles.goldBtnText}>
                    {simulateScanMut.isPending
                      ? 'Memvalidasi di Controller...'
                      : 'Buka Pintu (Scan Simulator)'}
                  </Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                disabled={issueQrMut.isPending}
                onPress={() => issueQrMut.mutate(activeAp.id)}
                style={({ pressed }) => [styles.goldBtn, pressed && styles.pressed]}
              >
                <Ionicons name="qr-code-outline" size={18} color={colors.brand.navy900} />
                <Text style={styles.goldBtnText}>
                  {issueQrMut.isPending
                    ? 'Menerbitkan Dynamic QR...'
                    : `Terbitkan Dynamic QR — ${activeAp.code}`}
                </Text>
              </Pressable>
            )}
          </View>
        ) : null}

        {/* Honest 4-Step Door Command Progress */}
        {scanResult ? (
          <View style={styles.successCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.sectionTitle}>Status Perintah Pintu</Text>
              <View style={[styles.badge, { backgroundColor: colors.semantic.successBg }]}>
                <Text style={[styles.badgeText, { color: colors.semantic.successText }]}>
                  {DOOR_PROGRESS_LABELS[scanResult.progress]?.label ?? scanResult.progress}
                </Text>
              </View>
            </View>
            <Text style={styles.meta}>{scanResult.honestMessage}</Text>
            <View style={styles.stepsList}>
              {scanResult.steps.map((step, i) => (
                <View key={step.key} style={styles.stepRow}>
                  <Ionicons
                    name={step.completed ? 'checkmark-circle' : 'ellipse-outline'}
                    size={18}
                    color={
                      step.completed ? colors.semantic.successText : colors.semantic.warningText
                    }
                  />
                  <Text style={styles.stepLabel}>
                    {i + 1}. {step.label}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {/* NFC Transparency Card */}
        <View style={styles.card}>
          <View style={styles.rowIconTitle}>
            <Ionicons name="card-outline" size={18} color={colors.brand.gold600} />
            <Text style={styles.sectionTitle}>NFC Access Credential</Text>
          </View>
          <Text style={styles.meta}>
            Mendukung kartu fisik MIFARE DESFire EV2/EV3 (tanpa UID statis). Karena pembatasan
            entitlement HCE pada iOS, Dynamic QR merupakan metode universal lintas Android &amp; iOS.
          </Text>
        </View>

        {/* Access History */}
        <View style={styles.card}>
          <View style={styles.rowIconTitle}>
            <Ionicons name="time-outline" size={18} color={colors.brand.navy900} />
            <Text style={styles.sectionTitle}>Riwayat Akses Pintu Terbaru</Text>
          </View>
          {(eventsQuery.data ?? []).length === 0 ? (
            <Text style={styles.meta}>Belum ada riwayat akses pintu.</Text>
          ) : (
            (eventsQuery.data ?? []).map((ev) => {
              const granted = ev.decision === 'GRANTED';
              return (
                <View key={ev.id} style={styles.eventRow}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.apName}>{ev.accessPointName}</Text>
                    <View
                      style={[
                        styles.badge,
                        {
                          backgroundColor: granted
                            ? colors.semantic.successBg
                            : colors.semantic.dangerBg,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          {
                            color: granted
                              ? colors.semantic.successText
                              : colors.semantic.dangerText,
                          },
                        ]}
                      >
                        {ev.decision}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.meta}>
                    {DOOR_PROGRESS_LABELS[ev.progress]?.label ?? ev.progress} · {ev.reasonCode}
                  </Text>
                </View>
              );
            })
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.neutral.canvas },
  container: { padding: layout.spacing.lg, gap: 16, paddingBottom: 32 },
  overline: {
    color: colors.brand.gold600,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.4,
  },
  screenTitle: { color: colors.brand.navy900, fontSize: 22, fontWeight: '800', marginTop: 2 },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.semantic.dangerBg,
    borderColor: colors.semantic.dangerBorder,
    borderWidth: 1,
    borderRadius: layout.radius.md,
    padding: 12,
  },
  errorText: { flex: 1, color: colors.semantic.dangerText, fontSize: 12, fontWeight: '600' },
  section: { gap: 10 },
  sectionTitle: { color: colors.brand.navy900, fontSize: 15, fontWeight: '700' },
  apList: { gap: 8 },
  apRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.neutral.surface,
    padding: 12,
    borderRadius: layout.radius.lg,
    borderWidth: 1,
    borderColor: colors.neutral.border,
    gap: 10,
  },
  apRowSelected: {
    borderColor: colors.brand.navy900,
    backgroundColor: '#FFFDF8',
  },
  apIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: colors.neutral.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  apIconSelected: { backgroundColor: colors.brand.navy900 },
  apName: { color: colors.brand.navy900, fontSize: 14, fontWeight: '700' },
  meta: { color: colors.neutral.textSecondary, fontSize: 12, lineHeight: 17 },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 10, fontWeight: '700' },
  qrStudioCard: {
    backgroundColor: colors.brand.navy900,
    borderRadius: layout.radius.xl,
    padding: 20,
    gap: 10,
    shadowColor: colors.brand.navy950,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 6,
  },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  qrOverline: {
    color: colors.brand.gold500,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  statusDotPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#34D399' },
  statusDotText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
  qrDoorTitle: { color: '#FFFFFF', fontSize: 19, fontWeight: '800', marginTop: 2 },
  qrDoorSub: { color: '#CBD5E1', fontSize: 12, marginBottom: 4 },
  qrActiveBox: { gap: 12, marginTop: 4 },
  qrVisualPlate: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 18,
    alignItems: 'center',
    gap: 10,
    borderWidth: 2,
    borderColor: colors.brand.gold200,
  },
  qrTokenPreview: {
    color: colors.brand.navy900,
    fontSize: 11,
    fontFamily: 'monospace',
    fontWeight: '700',
    textAlign: 'center',
  },
  countdownWrap: { gap: 6 },
  countdownLabel: { color: '#CBD5E1', fontSize: 11, fontWeight: '600' },
  countdownTime: { color: colors.brand.gold200, fontSize: 13, fontWeight: '800', fontFamily: 'monospace' },
  progressTrack: {
    height: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.18)',
    overflow: 'hidden',
  },
  progressFill: { height: '100%', backgroundColor: colors.brand.gold500, borderRadius: 999 },
  goldBtn: {
    minHeight: 50,
    borderRadius: layout.radius.md,
    backgroundColor: colors.brand.gold100,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  goldBtnText: { color: colors.brand.navy900, fontSize: 14, fontWeight: '800' },
  pressed: { opacity: 0.88 },
  successCard: {
    backgroundColor: colors.neutral.surface,
    borderColor: colors.semantic.successBorder,
    borderWidth: 1,
    borderRadius: layout.radius.lg,
    padding: 16,
    gap: 8,
  },
  stepsList: { gap: 6, marginTop: 4 },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepLabel: { fontSize: 13, color: colors.neutral.textPrimary, fontWeight: '500' },
  card: {
    backgroundColor: colors.neutral.surface,
    borderColor: colors.neutral.border,
    borderWidth: 1,
    borderRadius: layout.radius.lg,
    padding: 16,
    gap: 8,
  },
  rowIconTitle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  eventRow: {
    borderTopWidth: 1,
    borderTopColor: colors.neutral.border,
    paddingTop: 10,
    gap: 3,
  },
});
