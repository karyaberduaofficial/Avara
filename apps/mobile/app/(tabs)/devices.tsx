import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, DEVICE_LIFECYCLE_BADGES, INTEGRATION_MODE_BADGES, layout } from '@avara/ui-tokens';
import type { DeviceLifecycleStatus, IntegrationMode } from '@avara/shared-types';
import React, { useCallback, useState } from 'react';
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

interface ResidentUnitItem {
  unit: { id: string; unitCode: string; occupancyMode: string };
}

interface UnitDeviceItem {
  id: string;
  deviceCode: string;
  name: string;
  category: string;
  integrationMode: IntegrationMode;
  lifecycleStatus: DeviceLifecycleStatus;
  isSafetyCritical: boolean;
  capabilities: string[];
  latestState: Record<string, unknown>;
  lastCommand: { command: string; status: string } | null;
}

interface UnitSceneItem {
  id: string;
  sceneKey: 'WELCOME_HOME' | 'SLEEPING' | 'LEAVING';
  name: string;
  actions: Array<{ id: string; command: string; device: { name: string } }>;
}

function sceneMeta(sceneKey: UnitSceneItem['sceneKey']): {
  icon: keyof typeof Ionicons.glyphMap;
  subtitle: string;
  dark: boolean;
} {
  if (sceneKey === 'WELCOME_HOME') {
    return { icon: 'sunny', subtitle: 'Lampu & AC nyaman', dark: false };
  }
  if (sceneKey === 'SLEEPING') {
    return { icon: 'moon', subtitle: 'Redup & sejuk malam', dark: true };
  }
  return { icon: 'exit-outline', subtitle: 'Hemat energi keluar', dark: false };
}

function deviceIcon(category: string): keyof typeof Ionicons.glyphMap {
  const up = category.toUpperCase();
  if (up.includes('LIGHT')) return 'bulb';
  if (up.includes('AC') || up.includes('HVAC') || up.includes('THERMO')) return 'snow';
  if (up.includes('CURTAIN')) return 'browsers-outline';
  if (up.includes('SMOKE') || up.includes('LEAK') || up.includes('SAFETY')) return 'shield-checkmark';
  return 'hardware-chip';
}

export default function DevicesTabScreen() {
  const qc = useQueryClient();
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const { refetchInterval } = useScreenLiveSync(
    useCallback(() => {
      void qc.invalidateQueries({ queryKey: ['mobile-resident-units'] });
      void qc.invalidateQueries({ queryKey: ['mobile-unit-devices'] });
      void qc.invalidateQueries({ queryKey: ['mobile-unit-scenes'] });
    }, [qc]),
  );

  const unitsQuery = useQuery({
    queryKey: ['mobile-resident-units'],
    queryFn: () => mobileApiRequest<ResidentUnitItem[]>('/resident/units'),
    refetchInterval,
  });

  const primaryUnit = unitsQuery.data?.[0]?.unit;

  const devicesQuery = useQuery({
    queryKey: ['mobile-unit-devices', primaryUnit?.id],
    queryFn: () => mobileApiRequest<UnitDeviceItem[]>(`/units/${primaryUnit!.id}/devices`),
    enabled: Boolean(primaryUnit?.id),
    refetchInterval,
  });

  const scenesQuery = useQuery({
    queryKey: ['mobile-unit-scenes', primaryUnit?.id],
    queryFn: () => mobileApiRequest<UnitSceneItem[]>(`/units/${primaryUnit!.id}/scenes`),
    enabled: Boolean(primaryUnit?.id),
    refetchInterval,
  });

  const commandMut = useMutation({
    mutationFn: ({
      deviceId,
      command,
      payload,
    }: {
      deviceId: string;
      command: string;
      payload: Record<string, unknown>;
    }) =>
      mobileApiRequest<{ status: string }>(`/devices/${deviceId}/commands`, {
        method: 'POST',
        body: JSON.stringify({
          command,
          payload,
          idempotencyKey: `mob_${deviceId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        }),
      }),
    onSuccess: (res) => {
      setFeedback(`Status perintah perangkat: ${res.status}`);
      void qc.invalidateQueries({ queryKey: ['mobile-unit-devices', primaryUnit?.id] });
    },
    onError: (err: Error) => setFeedback(err.message),
  });

  const sceneMut = useMutation({
    mutationFn: (sceneId: string) =>
      mobileApiRequest<{ name: string; results: Array<{ deviceCode: string; status: string }> }>(
        `/units/${primaryUnit!.id}/scenes/${sceneId}/execute`,
        { method: 'POST', body: '{}' },
      ),
    onSuccess: (res) => {
      const summary = res.results.map((r) => `${r.deviceCode}: ${r.status}`).join(', ');
      setFeedback(`Scene "${res.name}" tereksekusi — ${summary}`);
      void qc.invalidateQueries({ queryKey: ['mobile-unit-devices', primaryUnit?.id] });
    },
    onError: (err: Error) => setFeedback(err.message),
  });

  const devices = devicesQuery.data ?? [];
  const activeCount = devices.filter(
    (d) => d.lifecycleStatus === 'ONLINE' && d.latestState?.power === true,
  ).length;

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
                await Promise.all([devicesQuery.refetch(), scenesQuery.refetch()]);
              } finally {
                setManualRefreshing(false);
              }
            }}
          />
        }
      >
        {/* Header */}
        <View style={styles.rowBetween}>
          <View>
            <Text style={styles.overline}>
              SMART ROOM CONTROL {primaryUnit ? `· UNIT ${primaryUnit.unitCode}` : ''}
            </Text>
            <Text style={styles.screenTitle}>Kendali Perangkat</Text>
          </View>
          <View style={styles.activePill}>
            <Text style={styles.activePillText}>
              {activeCount}/{devices.length} ON
            </Text>
          </View>
        </View>

        {feedback ? (
          <View style={styles.banner}>
            <Ionicons name="information-circle" size={18} color={colors.semantic.infoText} />
            <Text style={styles.bannerText}>{feedback}</Text>
          </View>
        ) : null}

        {/* Visual Automation Scenes */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Automation Scenes</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.sceneScroll}
          >
            {(scenesQuery.data ?? []).map((sc) => {
              const meta = sceneMeta(sc.sceneKey);
              return (
                <Pressable
                  key={sc.id}
                  disabled={sceneMut.isPending}
                  onPress={() => sceneMut.mutate(sc.id)}
                  style={({ pressed }) => [
                    styles.sceneCard,
                    meta.dark ? styles.sceneCardDark : styles.sceneCardLight,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={[styles.sceneIcon, meta.dark && styles.sceneIconDark]}>
                    <Ionicons
                      name={meta.icon}
                      size={20}
                      color={meta.dark ? colors.brand.gold500 : colors.brand.gold600}
                    />
                  </View>
                  <Text style={[styles.sceneTitle, meta.dark && { color: '#FFFFFF' }]}>
                    {sc.name}
                  </Text>
                  <Text style={[styles.sceneSub, meta.dark && { color: '#CBD5E1' }]}>
                    {meta.subtitle}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <Text style={styles.meta}>
            Perangkat keselamatan (smoke/water leak detector) dikecualikan otomatis dari seluruh scene.
          </Text>
        </View>

        {/* Unit Smart Devices */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Perangkat Ruangan</Text>
          {devicesQuery.isLoading ? (
            <ActivityIndicator color={colors.brand.navy900} />
          ) : (
            devices.map((dev) => {
              const modeBadge = INTEGRATION_MODE_BADGES[dev.integrationMode];
              const statusBadge = DEVICE_LIFECYCLE_BADGES[dev.lifecycleStatus];
              const isOnline = dev.lifecycleStatus === 'ONLINE';
              const powerOn = dev.latestState?.power === true;
              const tempC = typeof dev.latestState?.tempC === 'number' ? dev.latestState.tempC : 24;
              const brightness =
                typeof dev.latestState?.brightness === 'number'
                  ? dev.latestState.brightness
                  : null;
              const isActive = isOnline && powerOn && !dev.isSafetyCritical;

              return (
                <View
                  key={dev.id}
                  style={[
                    styles.deviceCard,
                    isActive && styles.deviceCardActive,
                    !isOnline && styles.deviceCardOffline,
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <View style={styles.deviceHeadLeft}>
                      <View
                        style={[
                          styles.deviceIconBox,
                          isActive
                            ? styles.deviceIconActive
                            : dev.isSafetyCritical
                              ? styles.deviceIconSafety
                              : null,
                        ]}
                      >
                        <Ionicons
                          name={deviceIcon(dev.category)}
                          size={20}
                          color={
                            dev.isSafetyCritical
                              ? colors.semantic.warningText
                              : isActive
                                ? colors.brand.gold200
                                : colors.brand.navy900
                          }
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.deviceName}>{dev.name}</Text>
                        <Text style={styles.meta}>
                          {dev.deviceCode} · {dev.category}
                        </Text>
                      </View>
                    </View>

                    {!dev.isSafetyCritical && isOnline && dev.capabilities.includes('SET_POWER') ? (
                      <Pressable
                        disabled={commandMut.isPending}
                        onPress={() =>
                          commandMut.mutate({
                            deviceId: dev.id,
                            command: 'SET_POWER',
                            payload: { value: !powerOn },
                          })
                        }
                        style={[styles.powerPill, powerOn ? styles.powerPillOn : styles.powerPillOff]}
                      >
                        <Ionicons
                          name="power"
                          size={15}
                          color={powerOn ? '#FFFFFF' : colors.brand.navy900}
                        />
                        <Text
                          style={[
                            styles.powerPillText,
                            { color: powerOn ? '#FFFFFF' : colors.brand.navy900 },
                          ]}
                        >
                          {powerOn ? 'ON' : 'OFF'}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>

                  {/* Status Pills */}
                  <View style={styles.badgeRow}>
                    <View style={[styles.badge, { backgroundColor: statusBadge.backgroundColor }]}>
                      <Text style={[styles.badgeText, { color: statusBadge.textColor }]}>
                        {statusBadge.label}
                      </Text>
                    </View>
                    <View style={[styles.badge, { backgroundColor: modeBadge.backgroundColor }]}>
                      <Text style={[styles.badgeText, { color: modeBadge.textColor }]}>
                        {modeBadge.label}
                      </Text>
                    </View>
                    {dev.isSafetyCritical ? (
                      <View style={[styles.badge, { backgroundColor: colors.semantic.warningBg }]}>
                        <Text style={[styles.badgeText, { color: colors.semantic.warningText }]}>
                          SAFETY PROTECTED
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  {/* Contextual Controls */}
                  {dev.isSafetyCritical ? (
                    <Text style={styles.safetyNote}>
                      Mode pemantauan (read-only) — perangkat keselamatan tidak dapat dimatikan.
                    </Text>
                  ) : !isOnline ? (
                    <Text style={styles.offlineNote}>
                      Perangkat sedang {dev.lifecycleStatus}. Kontrol dinonaktifkan agar status tetap akurat.
                    </Text>
                  ) : (
                    <View style={styles.controlsWrap}>
                      {dev.capabilities.includes('SET_TEMPERATURE') ? (
                        <View style={styles.stepperRow}>
                          <Text style={styles.stepperLabel}>Suhu Target AC</Text>
                          <View style={styles.stepperBox}>
                            <Pressable
                              disabled={commandMut.isPending || tempC <= 16}
                              onPress={() =>
                                commandMut.mutate({
                                  deviceId: dev.id,
                                  command: 'SET_TEMPERATURE',
                                  payload: { tempC: Math.max(16, tempC - 1) },
                                })
                              }
                              style={styles.stepBtn}
                            >
                              <Ionicons name="remove" size={18} color={colors.brand.navy900} />
                            </Pressable>
                            <Text style={styles.stepperValue}>{tempC}°C</Text>
                            <Pressable
                              disabled={commandMut.isPending || tempC >= 30}
                              onPress={() =>
                                commandMut.mutate({
                                  deviceId: dev.id,
                                  command: 'SET_TEMPERATURE',
                                  payload: { tempC: Math.min(30, tempC + 1) },
                                })
                              }
                              style={styles.stepBtn}
                            >
                              <Ionicons name="add" size={18} color={colors.brand.navy900} />
                            </Pressable>
                          </View>
                        </View>
                      ) : null}

                      {dev.capabilities.includes('SET_BRIGHTNESS') && brightness !== null ? (
                        <View style={styles.stepperRow}>
                          <Text style={styles.stepperLabel}>Intensitas Cahaya</Text>
                          <View style={styles.stepperBox}>
                            <Pressable
                              disabled={commandMut.isPending || brightness <= 10}
                              onPress={() =>
                                commandMut.mutate({
                                  deviceId: dev.id,
                                  command: 'SET_BRIGHTNESS',
                                  payload: { brightness: Math.max(10, brightness - 15) },
                                })
                              }
                              style={styles.stepBtn}
                            >
                              <Ionicons name="remove" size={18} color={colors.brand.navy900} />
                            </Pressable>
                            <Text style={styles.stepperValue}>{brightness}%</Text>
                            <Pressable
                              disabled={commandMut.isPending || brightness >= 100}
                              onPress={() =>
                                commandMut.mutate({
                                  deviceId: dev.id,
                                  command: 'SET_BRIGHTNESS',
                                  payload: { brightness: Math.min(100, brightness + 15) },
                                })
                              }
                              style={styles.stepBtn}
                            >
                              <Ionicons name="add" size={18} color={colors.brand.navy900} />
                            </Pressable>
                          </View>
                        </View>
                      ) : null}
                    </View>
                  )}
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
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  overline: {
    color: colors.brand.gold600,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.3,
  },
  screenTitle: { color: colors.brand.navy900, fontSize: 22, fontWeight: '800', marginTop: 2 },
  activePill: {
    backgroundColor: colors.brand.gold100,
    borderColor: colors.brand.gold200,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  activePillText: { color: colors.brand.navy900, fontSize: 12, fontWeight: '800' },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.semantic.infoBg,
    borderColor: colors.semantic.infoBorder,
    borderWidth: 1,
    borderRadius: layout.radius.md,
    padding: 12,
  },
  bannerText: { flex: 1, color: colors.semantic.infoText, fontSize: 12, fontWeight: '600' },
  section: { gap: 10 },
  sectionTitle: { color: colors.brand.navy900, fontSize: 15, fontWeight: '800' },
  sceneScroll: { gap: 10, paddingVertical: 2 },
  sceneCard: {
    width: 148,
    borderRadius: layout.radius.lg,
    padding: 14,
    gap: 6,
    borderWidth: 1,
  },
  sceneCardLight: {
    backgroundColor: colors.neutral.surface,
    borderColor: colors.neutral.border,
  },
  sceneCardDark: {
    backgroundColor: colors.brand.navy900,
    borderColor: colors.brand.navy800,
  },
  sceneIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: colors.brand.gold100,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  sceneIconDark: { backgroundColor: 'rgba(255,255,255,0.12)' },
  sceneTitle: { color: colors.brand.navy900, fontSize: 14, fontWeight: '800' },
  sceneSub: { color: colors.neutral.textMuted, fontSize: 11 },
  pressed: { opacity: 0.85 },
  deviceCard: {
    backgroundColor: colors.neutral.surface,
    borderColor: colors.neutral.border,
    borderWidth: 1,
    borderRadius: layout.radius.lg,
    padding: 16,
    gap: 10,
  },
  deviceCardActive: {
    borderColor: colors.brand.gold200,
    backgroundColor: '#FFFDF8',
  },
  deviceCardOffline: { opacity: 0.78 },
  deviceHeadLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  deviceIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: colors.neutral.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deviceIconActive: { backgroundColor: colors.brand.navy900 },
  deviceIconSafety: { backgroundColor: colors.semantic.warningBg },
  deviceName: { color: colors.brand.navy900, fontSize: 15, fontWeight: '700' },
  meta: { color: colors.neutral.textSecondary, fontSize: 12, lineHeight: 17 },
  powerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 38,
    paddingHorizontal: 13,
    borderRadius: 999,
    borderWidth: 1,
  },
  powerPillOn: { backgroundColor: colors.brand.navy900, borderColor: colors.brand.navy900 },
  powerPillOff: { backgroundColor: colors.neutral.canvas, borderColor: colors.neutral.borderStrong },
  powerPillText: { fontSize: 12, fontWeight: '800' },
  badgeRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 10, fontWeight: '700' },
  safetyNote: { fontSize: 12, color: colors.semantic.warningText, fontWeight: '500' },
  offlineNote: { fontSize: 12, color: colors.neutral.textMuted, fontWeight: '500' },
  controlsWrap: {
    borderTopWidth: 1,
    borderTopColor: colors.neutral.border,
    paddingTop: 10,
    gap: 8,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  stepperLabel: { fontSize: 13, fontWeight: '600', color: colors.brand.navy900 },
  stepperBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.neutral.canvas,
    borderColor: colors.neutral.borderStrong,
    borderWidth: 1,
    borderRadius: 10,
    overflow: 'hidden',
  },
  stepBtn: {
    width: 40,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperValue: {
    minWidth: 50,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '800',
    color: colors.brand.navy900,
    fontFamily: 'monospace',
  },
});
