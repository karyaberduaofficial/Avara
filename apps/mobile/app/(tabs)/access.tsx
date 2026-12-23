import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, DOOR_PROGRESS_LABELS, INTEGRATION_MODE_BADGES, layout } from '@avara/ui-tokens';
import type { DoorCommandProgress } from '@avara/shared-types';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { mobileApiRequest } from '../../src/lib/api';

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
  const [selectedApId, setSelectedApId] = useState<string | null>(null);
  const [issuedQr, setIssuedQr] = useState<IssuedQrResponse | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [scanResult, setScanResult] = useState<ValidateQrResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pointsQuery = useQuery({
    queryKey: ['mobile-access-points'],
    queryFn: () => mobileApiRequest<AccessPointItem[]>('/access/points'),
  });

  const eventsQuery = useQuery({
    queryKey: ['mobile-access-events'],
    queryFn: () => mobileApiRequest<AccessEventItem[]>('/access/events?limit=10'),
  });

  const activeAp =
    pointsQuery.data?.find((p) => p.id === selectedApId) ?? pointsQuery.data?.[0] ?? null;

  useEffect(() => {
    if (!issuedQr) {
      setSecondsLeft(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.floor((new Date(issuedQr.expiresAt).getTime() - Date.now()) / 1000));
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

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.screenTitle}>Smart Door Access</Text>

        {errorMsg ? (
          <View style={styles.errorBanner} accessibilityRole="alert">
            <Text style={styles.errorText}>{errorMsg}</Text>
          </View>
        ) : null}

        {/* Access Point Selector */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Pilih Titik Pintu</Text>
          {pointsQuery.isLoading ? (
            <ActivityIndicator color={colors.brand.navy900} />
          ) : (
            (pointsQuery.data ?? []).map((ap) => {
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
                  <View style={{ flex: 1 }}>
                    <Text style={styles.apName}>{ap.name}</Text>
                    <Text style={styles.meta}>
                      {ap.locationLabel} · {ap.hasDoorSensor ? 'Sensor Pintu Aktif' : 'Tanpa Sensor Pintu'}
                    </Text>
                  </View>
                  <View style={[styles.badge, { backgroundColor: simBadge.backgroundColor }]}>
                    <Text style={[styles.badgeText, { color: simBadge.textColor }]}>
                      {ap.device.integrationMode}
                    </Text>
                  </View>
                </Pressable>
              );
            })
          )}
        </View>

        {/* Dynamic QR Panel */}
        {activeAp ? (
          <View style={styles.card}>
            <Text style={styles.overline}>DYNAMIC QR · ONE-TIME OPAQUE TOKEN (TANPA PII)</Text>
            {issuedQr && secondsLeft > 0 ? (
              <View style={styles.qrPanel}>
                <View style={styles.qrFrame}>
                  <Text style={styles.qrLabel}>DYNAMIC QR AKTIF</Text>
                  <Text style={styles.qrTokenPreview} numberOfLines={2}>
                    {issuedQr.qrPayload}
                  </Text>
                </View>
                <Text style={styles.countdown}>
                  Berlaku: 00:{String(secondsLeft).padStart(2, '0')} · Sekali Pakai
                </Text>
                <Pressable
                  disabled={simulateScanMut.isPending}
                  onPress={() => simulateScanMut.mutate(issuedQr)}
                  style={styles.primaryBtn}
                >
                  <Text style={styles.primaryBtnText}>
                    {simulateScanMut.isPending ? 'Memvalidasi di Pintu...' : 'Simulasikan Scan QR di Pintu'}
                  </Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                disabled={issueQrMut.isPending}
                onPress={() => issueQrMut.mutate(activeAp.id)}
                style={styles.primaryBtn}
              >
                <Text style={styles.primaryBtnText}>
                  {issueQrMut.isPending
                    ? 'Menerbitkan Token...'
                    : `Terbitkan Dynamic QR — ${activeAp.code}`}
                </Text>
              </Pressable>
            )}
          </View>
        ) : null}

        {/* Honest 4-Step Access Progress (FR-ACC-013) */}
        {scanResult ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>
              Status Perintah Pintu ({DOOR_PROGRESS_LABELS[scanResult.progress]?.label ?? scanResult.progress})
            </Text>
            <Text style={styles.meta}>{scanResult.honestMessage}</Text>
            {scanResult.steps.map((step, i) => (
              <View key={step.key} style={styles.stepRow}>
                <Text style={[styles.stepCheck, step.completed ? styles.stepOk : styles.stepNeutral]}>
                  {step.completed ? '✓' : '•'}
                </Text>
                <Text style={styles.stepLabel}>
                  {i + 1}. {step.label}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {/* Transparent NFC Note */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>NFC Access Credential</Text>
          <Text style={styles.meta}>
            Mendukung kartu fisik MIFARE DESFire EV2/EV3 (tanpa UID statis). Emulasi NFC pada iOS dibatasi entitlement komersial Apple sehingga Dynamic QR adalah metode utama lintas Android & iOS.
          </Text>
        </View>

        {/* Recent Access Events */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Riwayat Akses Pintu Terbaru</Text>
          {(eventsQuery.data ?? []).length === 0 ? (
            <Text style={styles.meta}>Belum ada riwayat akses pintu.</Text>
          ) : (
            (eventsQuery.data ?? []).map((ev) => (
              <View key={ev.id} style={styles.eventRow}>
                <Text style={styles.apName}>
                  {ev.accessPointName} · {ev.decision}
                </Text>
                <Text style={styles.meta}>
                  {DOOR_PROGRESS_LABELS[ev.progress]?.label ?? ev.progress} ({ev.reasonCode})
                </Text>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.neutral.canvas },
  container: { padding: layout.spacing.lg, gap: layout.spacing.md },
  screenTitle: { color: colors.brand.navy900, fontSize: 22, fontWeight: '700' },
  errorBanner: {
    backgroundColor: colors.semantic.dangerBg,
    borderColor: colors.semantic.dangerBorder,
    borderWidth: 1,
    borderRadius: layout.radius.md,
    padding: layout.spacing.md,
  },
  errorText: { color: colors.semantic.dangerText, fontSize: 13, fontWeight: '500' },
  card: {
    backgroundColor: colors.neutral.surface,
    borderColor: colors.neutral.border,
    borderWidth: 1,
    borderRadius: layout.radius.lg,
    padding: layout.spacing.lg,
    gap: 8,
  },
  overline: { color: colors.brand.gold600, fontSize: 11, fontWeight: '700', letterSpacing: 0.8 },
  sectionTitle: { color: colors.brand.navy900, fontSize: 15, fontWeight: '700' },
  apRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.neutral.border,
    gap: 8,
  },
  apRowSelected: { borderColor: colors.brand.navy900, backgroundColor: colors.neutral.surfaceSubtle },
  apName: { color: colors.brand.navy900, fontSize: 14, fontWeight: '600' },
  meta: { color: colors.neutral.textSecondary, fontSize: 12, lineHeight: 17 },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 10, fontWeight: '700' },
  qrPanel: { alignItems: 'center', gap: 10, marginTop: 6 },
  qrFrame: {
    width: '100%',
    backgroundColor: colors.brand.navy900,
    borderRadius: 14,
    padding: 20,
    alignItems: 'center',
    gap: 8,
  },
  qrLabel: { color: colors.brand.gold100, fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  qrTokenPreview: { color: '#FFFFFF', fontSize: 12, fontFamily: 'monospace', textAlign: 'center' },
  countdown: { color: colors.semantic.warningText, fontSize: 13, fontWeight: '700' },
  primaryBtn: {
    width: '100%',
    minHeight: layout.touchTargetMinPx,
    borderRadius: layout.radius.md,
    backgroundColor: colors.brand.navy900,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4 },
  stepCheck: { fontSize: 14, fontWeight: '700' },
  stepOk: { color: colors.semantic.successText },
  stepNeutral: { color: colors.semantic.warningText },
  stepLabel: { fontSize: 13, color: colors.neutral.textPrimary },
  eventRow: {
    borderTopWidth: 1,
    borderTopColor: colors.neutral.border,
    paddingTop: 8,
  },
});
