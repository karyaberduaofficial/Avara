import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, DEVICE_LIFECYCLE_BADGES, INTEGRATION_MODE_BADGES, layout } from '@avara/ui-tokens';
import type { DeviceLifecycleStatus, IntegrationMode } from '@avara/shared-types';
import React, { useState } from 'react';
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

export default function DevicesTabScreen() {
  const qc = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);

  const unitsQuery = useQuery({
    queryKey: ['mobile-resident-units'],
    queryFn: () => mobileApiRequest<ResidentUnitItem[]>('/resident/units'),
  });

  const primaryUnit = unitsQuery.data?.[0]?.unit;

  const devicesQuery = useQuery({
    queryKey: ['mobile-unit-devices', primaryUnit?.id],
    queryFn: () => mobileApiRequest<UnitDeviceItem[]>(`/units/${primaryUnit!.id}/devices`),
    enabled: Boolean(primaryUnit?.id),
  });

  const scenesQuery = useQuery({
    queryKey: ['mobile-unit-scenes', primaryUnit?.id],
    queryFn: () => mobileApiRequest<UnitSceneItem[]>(`/units/${primaryUnit!.id}/scenes`),
    enabled: Boolean(primaryUnit?.id),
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
      setFeedback(`Scene "${res.name}" selesai — ${summary}`);
      void qc.invalidateQueries({ queryKey: ['mobile-unit-devices', primaryUnit?.id] });
    },
    onError: (err: Error) => setFeedback(err.message),
  });

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={devicesQuery.isFetching}
            onRefresh={() => {
              void devicesQuery.refetch();
              void scenesQuery.refetch();
            }}
          />
        }
      >
        <Text style={styles.screenTitle}>
          Room Control {primaryUnit ? `· Unit ${primaryUnit.unitCode}` : ''}
        </Text>

        {feedback ? (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>{feedback}</Text>
          </View>
        ) : null}

        {/* Scenes (FR-IOT-005..007) */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Automation Scenes</Text>
          <View style={styles.sceneRow}>
            {(scenesQuery.data ?? []).map((sc) => (
              <Pressable
                key={sc.id}
                disabled={sceneMut.isPending}
                onPress={() => sceneMut.mutate(sc.id)}
                style={styles.sceneBtn}
              >
                <Text style={styles.sceneBtnText}>{sc.name}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.meta}>
            Perangkat keselamatan (smoke/water leak detector) dikecualikan secara otomatis dari seluruh scene (FR-IOT-007).
          </Text>
        </View>

        {/* Unit Devices */}
        {devicesQuery.isLoading ? (
          <ActivityIndicator color={colors.brand.navy900} />
        ) : (
          (devicesQuery.data ?? []).map((dev) => {
            const modeBadge = INTEGRATION_MODE_BADGES[dev.integrationMode];
            const statusBadge = DEVICE_LIFECYCLE_BADGES[dev.lifecycleStatus];
            const isOnline = dev.lifecycleStatus === 'ONLINE';
            const powerOn = dev.latestState?.power === true;
            const tempC = typeof dev.latestState?.tempC === 'number' ? dev.latestState.tempC : 24;

            return (
              <View key={dev.id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.deviceName}>{dev.name}</Text>
                    <Text style={styles.meta}>{dev.deviceCode}</Text>
                  </View>
                  <View style={[styles.badge, { backgroundColor: modeBadge.backgroundColor }]}>
                    <Text style={[styles.badgeText, { color: modeBadge.textColor }]}>
                      {modeBadge.label}
                    </Text>
                  </View>
                </View>

                <View style={styles.badgeRow}>
                  <View style={[styles.badge, { backgroundColor: statusBadge.backgroundColor }]}>
                    <Text style={[styles.badgeText, { color: statusBadge.textColor }]}>
                      {statusBadge.label}
                    </Text>
                  </View>
                  {dev.isSafetyCritical ? (
                    <View
                      style={[styles.badge, { backgroundColor: colors.semantic.warningBg }]}
                    >
                      <Text style={[styles.badgeText, { color: colors.semantic.warningText }]}>
                        SAFETY PROTECTED
                      </Text>
                    </View>
                  ) : null}
                </View>

                <Text style={styles.stateText}>State: {JSON.stringify(dev.latestState)}</Text>

                {dev.isSafetyCritical ? (
                  <Text style={styles.meta}>
                    Mode baca saja — perangkat keselamatan tidak dapat dimatikan penghuni.
                  </Text>
                ) : !isOnline ? (
                  <Text style={styles.offlineNote}>
                    Perangkat sedang {dev.lifecycleStatus}. Kontrol dinonaktifkan untuk mencegah status palsu.
                  </Text>
                ) : (
                  <View style={styles.controlsRow}>
                    {dev.capabilities.includes('SET_POWER') ? (
                      <Pressable
                        disabled={commandMut.isPending}
                        onPress={() =>
                          commandMut.mutate({
                            deviceId: dev.id,
                            command: 'SET_POWER',
                            payload: { value: !powerOn },
                          })
                        }
                        style={[styles.ctrlBtn, powerOn ? styles.ctrlActive : styles.ctrlIdle]}
                      >
                        <Text
                          style={[
                            styles.ctrlBtnText,
                            { color: powerOn ? '#FFFFFF' : colors.brand.navy900 },
                          ]}
                        >
                          {powerOn ? 'ON → Matikan' : 'OFF → Nyalakan'}
                        </Text>
                      </Pressable>
                    ) : null}
                    {dev.capabilities.includes('SET_TEMPERATURE') ? (
                      <Pressable
                        disabled={commandMut.isPending}
                        onPress={() =>
                          commandMut.mutate({
                            deviceId: dev.id,
                            command: 'SET_TEMPERATURE',
                            payload: { tempC: tempC <= 20 ? 24 : tempC - 1 },
                          })
                        }
                        style={[styles.ctrlBtn, styles.ctrlIdle]}
                      >
                        <Text style={[styles.ctrlBtnText, { color: colors.brand.navy900 }]}>
                          Suhu: {tempC}°C
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                )}
              </View>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.neutral.canvas },
  container: { padding: layout.spacing.lg, gap: layout.spacing.md },
  screenTitle: { color: colors.brand.navy900, fontSize: 22, fontWeight: '700' },
  banner: {
    backgroundColor: colors.semantic.infoBg,
    borderColor: colors.semantic.infoBorder,
    borderWidth: 1,
    borderRadius: layout.radius.md,
    padding: layout.spacing.md,
  },
  bannerText: { color: colors.semantic.infoText, fontSize: 13, fontWeight: '500' },
  card: {
    backgroundColor: colors.neutral.surface,
    borderColor: colors.neutral.border,
    borderWidth: 1,
    borderRadius: layout.radius.lg,
    padding: layout.spacing.lg,
    gap: 8,
  },
  sectionTitle: { color: colors.brand.navy900, fontSize: 15, fontWeight: '700' },
  sceneRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  sceneBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: colors.brand.navy900,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sceneBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  deviceName: { color: colors.brand.navy900, fontSize: 15, fontWeight: '700' },
  meta: { color: colors.neutral.textSecondary, fontSize: 12, lineHeight: 17 },
  badgeRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 10, fontWeight: '700' },
  stateText: { fontSize: 12, fontFamily: 'monospace', color: colors.neutral.textPrimary },
  offlineNote: { fontSize: 12, color: colors.semantic.warningText, fontWeight: '500' },
  controlsRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  ctrlBtn: {
    flex: 1,
    minHeight: layout.touchTargetMinPx,
    borderRadius: layout.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  ctrlActive: { backgroundColor: colors.brand.navy900, borderColor: colors.brand.navy900 },
  ctrlIdle: { backgroundColor: colors.neutral.canvas, borderColor: colors.neutral.borderStrong },
  ctrlBtnText: { fontSize: 13, fontWeight: '600' },
});
