'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Cpu,
  History,
  Lightbulb,
  Power,
  RefreshCw,
  Shield,
  Thermometer,
  Wifi,
  WifiOff,
  Wind,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import { apiRequest, formatJakartaDateTime } from '@/lib/api';
import type { CurrentStaffUser } from './app-shell';
import { AvaraDialog } from './avara-dialog';
import { StatusBadge, type BadgeTone } from './status-badge';
import { useToast } from './toast-provider';

interface DeviceItem {
  id: string;
  deviceCode: string;
  name: string;
  category: string;
  integrationMode: string;
  lifecycleStatus: string;
  isSafetyCritical: boolean;
  lastSeenAt: string | null;
  unit: { id: string; unitCode: string } | null;
  area: { id: string; code: string; name: string } | null;
  capabilities: string[];
  latestState: Record<string, unknown>;
  latestStateAt: string | null;
  lastCommand: { id: string; command: string; status: string; reasonCode: string | null } | null;
}

interface DevicesListResponse {
  mqttHealth: {
    mqttConnected: boolean;
    gateways: Record<string, { status: string; integrationMode: string; reportedAtUtc: string }>;
  };
  devices: DeviceItem[];
}

interface AssetHistoryResponse {
  device: { id: string; deviceCode: string; name: string; category: string; lifecycleStatus: string };
  totalRepairsCount: number;
  failureBreakdown: Record<string, number>;
  records: Array<{
    id: string;
    failureCategory: string;
    summary: string;
    resolvedAt: string;
    technician: { fullName: string } | null;
    ticket: { ticketNumber: string } | null;
  }>;
}

function lifecycleTone(st: string): BadgeTone {
  if (st === 'ONLINE') return 'success';
  if (st === 'ERROR') return 'danger';
  if (st === 'DEGRADED' || st === 'MAINTENANCE') return 'warning';
  return 'neutral';
}

function wsOriginFromApiUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_URL ?? '';
  try {
    return new URL(raw).origin;
  } catch {
    return typeof window !== 'undefined' ? window.location.origin : '';
  }
}

function DeviceCategoryIcon({ category, active }: { category: string; active: boolean }) {
  const cls = `h-4.5 w-4.5 ${active ? 'text-avara-gold' : 'text-avara-muted'}`;
  const up = category.toUpperCase();
  if (up.includes('LIGHT')) return <Lightbulb className={cls} />;
  if (up.includes('AC') || up.includes('HVAC') || up.includes('THERMO')) return <Thermometer className={cls} />;
  if (up.includes('CURTAIN')) return <Wind className={cls} />;
  if (up.includes('SMOKE') || up.includes('SAFETY') || up.includes('LEAK')) return <Shield className="h-4.5 w-4.5 text-amber-700" />;
  return <Cpu className={cls} />;
}

export function IotDevicesPanel({ user }: { user: CurrentStaffUser }) {
  const qc = useQueryClient();
  const { notify } = useToast();
  const canManage = user.permissions.includes('devices:manage');

  const [devicesMap, setDevicesMap] = useState<Map<string, DeviceItem>>(new Map());
  const [groupBy, setGroupBy] = useState<'unit' | 'category'>('unit');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ONLINE' | 'OFFLINE' | 'ERROR' | 'SAFETY'>('ALL');
  const [historyDeviceId, setHistoryDeviceId] = useState<string | null>(null);

  const devicesQuery = useQuery({
    queryKey: ['iot-devices'],
    queryFn: () => apiRequest<DevicesListResponse>('/devices'),
  });

  const historyQuery = useQuery({
    queryKey: ['iot-device-history', historyDeviceId],
    queryFn: () => apiRequest<AssetHistoryResponse>(`/devices/${historyDeviceId}/maintenance-history`),
    enabled: Boolean(historyDeviceId),
  });

  useEffect(() => {
    if (!devicesQuery.data) return;
    setDevicesMap(new Map(devicesQuery.data.devices.map((d) => [d.id, d])));
  }, [devicesQuery.data]);

  useEffect(() => {
    const origin = wsOriginFromApiUrl();
    if (!origin) return;
    const socket = io(origin, {
      path: '/ws/events',
      withCredentials: true,
      transports: ['polling', 'websocket'],
    });

    socket.on(
      'device:state',
      (payload: {
        deviceId: string;
        lifecycleStatus: string;
        state: Record<string, unknown>;
        reportedAt: string;
      }) => {
        setDevicesMap((prev) => {
          const existing = prev.get(payload.deviceId);
          if (!existing) return prev;
          const next = new Map(prev);
          next.set(payload.deviceId, {
            ...existing,
            lifecycleStatus: payload.lifecycleStatus,
            latestState: payload.state,
            latestStateAt: payload.reportedAt,
            lastSeenAt: payload.reportedAt,
          });
          return next;
        });
      },
    );

    socket.on(
      'device:command',
      (payload: { commandId: string; deviceId: string; command: string; status: string; reasonCode?: string | null }) => {
        setDevicesMap((prev) => {
          const existing = prev.get(payload.deviceId);
          if (!existing) return prev;
          const next = new Map(prev);
          next.set(payload.deviceId, {
            ...existing,
            lastCommand: {
              id: payload.commandId,
              command: payload.command,
              status: payload.status,
              reasonCode: payload.reasonCode ?? null,
            },
          });
          return next;
        });
      },
    );

    return () => {
      socket.disconnect();
    };
  }, []);

  const toggleStatusMut = useMutation({
    mutationFn: ({ deviceId, nextStatus }: { deviceId: string; nextStatus: 'ONLINE' | 'OFFLINE' }) =>
      apiRequest(`/devices/${deviceId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ lifecycleStatus: nextStatus }),
      }),
    onSuccess: () => {
      notify('Status lifecycle perangkat diperbarui.', 'success');
      void qc.invalidateQueries({ queryKey: ['iot-devices'] });
    },
    onError: (e: Error) => notify(e.message, 'danger'),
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
      apiRequest<{ status: string }>(`/devices/${deviceId}/commands`, {
        method: 'POST',
        body: JSON.stringify({
          command,
          payload,
          idempotencyKey: `web_${deviceId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        }),
      }),
    onSuccess: (res) => {
      notify(`Hasil eksekusi perintah perangkat: ${res.status}`, 'success');
      void qc.invalidateQueries({ queryKey: ['iot-devices'] });
    },
    onError: (e: Error) => notify(e.message, 'danger'),
  });

  const allDevices = [...devicesMap.values()];
  const mqttHealth = devicesQuery.data?.mqttHealth;

  const onlineCount = allDevices.filter((d) => d.lifecycleStatus === 'ONLINE').length;
  const offlineCount = allDevices.filter((d) => d.lifecycleStatus === 'OFFLINE').length;
  const errorCount = allDevices.filter((d) => d.lifecycleStatus === 'ERROR' || d.lifecycleStatus === 'DEGRADED').length;
  const safetyCount = allDevices.filter((d) => d.isSafetyCritical).length;

  const grouped = useMemo(() => {
    const filtered = allDevices.filter((d) => {
      if (statusFilter === 'ONLINE') return d.lifecycleStatus === 'ONLINE';
      if (statusFilter === 'OFFLINE') return d.lifecycleStatus === 'OFFLINE';
      if (statusFilter === 'ERROR') return d.lifecycleStatus === 'ERROR' || d.lifecycleStatus === 'DEGRADED';
      if (statusFilter === 'SAFETY') return d.isSafetyCritical;
      return true;
    });

    const map = new Map<string, DeviceItem[]>();
    for (const d of filtered) {
      const key =
        groupBy === 'unit'
          ? d.unit
            ? `Unit ${d.unit.unitCode}`
            : d.area?.name ?? 'Area Gedung'
          : d.category;
      const arr = map.get(key) ?? [];
      arr.push(d);
      map.set(key, arr);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [allDevices, groupBy, statusFilter]);

  return (
    <div className="space-y-6">
      {/* MQTT Health & Operational Summary Strip */}
      <section className="avara-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-avara-navy text-avara-gold-accent">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-avara-navy">
                IoT Device Registry &amp; MQTT Gateway Monitor
              </h2>
              <p className="text-xs text-avara-muted">
                Seluruh state dan eksekusi perintah mengikuti konfirmasi ACK aktual dari broker MQTT.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge
              label={mqttHealth?.mqttConnected ? 'MQTT Broker: Connected' : 'MQTT Broker: Offline'}
              tone={mqttHealth?.mqttConnected ? 'success' : 'danger'}
            />
            <StatusBadge
              label={`${Object.keys(mqttHealth?.gateways ?? {}).length} Gateway Aktif`}
              tone="info"
            />
            <button
              type="button"
              onClick={() => void devicesQuery.refetch()}
              className="inline-flex h-9 items-center gap-1.5 rounded-inner border border-avara-border bg-white px-3 text-xs font-semibold text-avara-navy hover:bg-avara-subtle"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Segarkan
            </button>
          </div>
        </div>

        {/* Status Filter Chips & Grouping Switch */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-avara-border pt-4">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['ALL', `Semua (${allDevices.length})`],
                ['ONLINE', `Online (${onlineCount})`],
                ['OFFLINE', `Offline (${offlineCount})`],
                ['ERROR', `Error/Degraded (${errorCount})`],
                ['SAFETY', `Safety Protected (${safetyCount})`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setStatusFilter(k)}
                className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                  statusFilter === k
                    ? 'border-avara-navy bg-avara-navy text-white'
                    : 'border-avara-border bg-avara-canvas text-avara-muted hover:text-avara-navy'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-inner border border-avara-border bg-avara-canvas p-0.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setGroupBy('unit')}
              className={`rounded-md px-3 py-1 transition ${
                groupBy === 'unit' ? 'bg-avara-navy text-white' : 'text-avara-muted'
              }`}
            >
              Grup per Unit
            </button>
            <button
              type="button"
              onClick={() => setGroupBy('category')}
              className={`rounded-md px-3 py-1 transition ${
                groupBy === 'category' ? 'bg-avara-navy text-white' : 'text-avara-muted'
              }`}
            >
              Grup per Kategori
            </button>
          </div>
        </div>
      </section>

      {/* Grouped Device Cards */}
      {grouped.length === 0 ? (
        <div className="avara-surface p-10 text-center text-sm text-avara-muted">
          Tidak ada perangkat IoT yang sesuai dengan filter status.
        </div>
      ) : (
        grouped.map(([groupLabel, items]) => (
          <section key={groupLabel} className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-[0.16em] text-avara-gold">
                {groupLabel} · {items.length} Perangkat
              </h3>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {items.map((d) => {
                const powerOn = d.latestState?.power === true;
                const tempC = typeof d.latestState?.tempC === 'number' ? d.latestState.tempC : null;
                const brightness =
                  typeof d.latestState?.brightness === 'number' ? d.latestState.brightness : null;
                const isOnline = d.lifecycleStatus === 'ONLINE';
                const canControl = !d.isSafetyCritical && isOnline;

                return (
                  <article
                    key={d.id}
                    className={`avara-surface flex flex-col justify-between p-5 transition ${
                      powerOn && isOnline ? 'border-avara-gold-border' : ''
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <div
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                              d.isSafetyCritical
                                ? 'border-[#FDE09B] bg-[#FFF9EB]'
                                : powerOn && isOnline
                                  ? 'border-avara-gold-border bg-avara-gold-bg'
                                  : 'border-avara-border bg-avara-canvas'
                            }`}
                          >
                            <DeviceCategoryIcon category={d.category} active={powerOn && isOnline} />
                          </div>
                          <div>
                            <div className="font-mono text-[11px] font-bold text-avara-muted">
                              {d.deviceCode}
                            </div>
                            <h4 className="text-sm font-bold text-avara-navy">{d.name}</h4>
                            <div className="text-[11px] text-avara-muted">
                              {d.unit ? `Unit ${d.unit.unitCode}` : d.area?.name ?? 'Building'} ·{' '}
                              {d.category}
                            </div>
                          </div>
                        </div>
                        <StatusBadge label={d.lifecycleStatus} tone={lifecycleTone(d.lifecycleStatus)} />
                      </div>

                      <div className="mt-3 flex flex-wrap gap-1.5">
                        <StatusBadge label={d.integrationMode} tone="info" />
                        {d.isSafetyCritical && <StatusBadge label="SAFETY PROTECTED" tone="warning" />}
                        {d.lastCommand && (
                          <StatusBadge
                            label={`${d.lastCommand.command}: ${d.lastCommand.status}`}
                            tone={
                              d.lastCommand.status === 'SUCCEEDED'
                                ? 'success'
                                : d.lastCommand.status === 'TIMEOUT'
                                  ? 'warning'
                                  : 'danger'
                            }
                          />
                        )}
                      </div>

                      {/* Real-time Telemetry Preview */}
                      <div className="mt-3.5 rounded-inner border border-avara-border bg-avara-canvas px-3.5 py-2.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-avara-muted">State Aktual</span>
                          {d.lastSeenAt && (
                            <span className="font-mono text-[10px] tabular-nums text-avara-muted">
                              {formatJakartaDateTime(d.lastSeenAt)}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-3 font-mono text-xs font-semibold text-avara-navy">
                          {'power' in d.latestState && (
                            <span>Power: {powerOn ? 'ON' : 'OFF'}</span>
                          )}
                          {tempC !== null && <span>Suhu: {tempC}°C</span>}
                          {brightness !== null && <span>Cahaya: {brightness}%</span>}
                          {!('power' in d.latestState) && tempC === null && brightness === null && (
                            <span className="text-[11px] font-normal text-avara-muted">
                              {JSON.stringify(d.latestState)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Actions Footer */}
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-avara-border pt-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {d.isSafetyCritical ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#A84E08]">
                            <Shield className="h-3.5 w-3.5" /> Read-Only Safety
                          </span>
                        ) : (
                          <>
                            {d.capabilities.includes('SET_POWER') && (
                              <button
                                type="button"
                                disabled={!canControl || commandMut.isPending}
                                onClick={() =>
                                  commandMut.mutate({
                                    deviceId: d.id,
                                    command: 'SET_POWER',
                                    payload: { value: !powerOn },
                                  })
                                }
                                className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                                  powerOn
                                    ? 'bg-avara-navy text-white hover:bg-avara-navy-hover'
                                    : 'border border-avara-border bg-white text-avara-navy hover:bg-avara-subtle'
                                }`}
                              >
                                <Power className="h-3 w-3" />
                                {powerOn ? 'Matikan' : 'Nyalakan'}
                              </button>
                            )}
                            {d.capabilities.includes('SET_TEMPERATURE') && tempC !== null && (
                              <div className="inline-flex items-center rounded-lg border border-avara-border bg-white">
                                <button
                                  type="button"
                                  disabled={!canControl || commandMut.isPending || tempC <= 16}
                                  onClick={() =>
                                    commandMut.mutate({
                                      deviceId: d.id,
                                      command: 'SET_TEMPERATURE',
                                      payload: { tempC: Math.max(16, tempC - 1) },
                                    })
                                  }
                                  className="h-8 px-2 font-mono text-xs font-bold text-avara-navy hover:bg-avara-subtle disabled:opacity-40"
                                  aria-label="Turunkan suhu"
                                >
                                  −
                                </button>
                                <span className="px-1.5 font-mono text-[11px] font-semibold tabular-nums">
                                  {tempC}°C
                                </span>
                                <button
                                  type="button"
                                  disabled={!canControl || commandMut.isPending || tempC >= 30}
                                  onClick={() =>
                                    commandMut.mutate({
                                      deviceId: d.id,
                                      command: 'SET_TEMPERATURE',
                                      payload: { tempC: Math.min(30, tempC + 1) },
                                    })
                                  }
                                  className="h-8 px-2 font-mono text-xs font-bold text-avara-navy hover:bg-avara-subtle disabled:opacity-40"
                                  aria-label="Naikkan suhu"
                                >
                                  +
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setHistoryDeviceId(d.id)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-avara-border bg-white px-2.5 text-[11px] font-semibold text-avara-muted hover:text-avara-navy"
                          title="Riwayat pemeliharaan perangkat"
                        >
                          <History className="h-3 w-3" />
                          Riwayat
                        </button>
                        {canManage && !d.isSafetyCritical && (
                          <button
                            type="button"
                            onClick={() =>
                              toggleStatusMut.mutate({
                                deviceId: d.id,
                                nextStatus: isOnline ? 'OFFLINE' : 'ONLINE',
                              })
                            }
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-avara-border bg-avara-canvas px-2.5 text-[11px] font-semibold text-avara-ink hover:bg-avara-subtle"
                            title="Simulasikan status ONLINE/OFFLINE"
                          >
                            {isOnline ? <WifiOff className="h-3 w-3" /> : <Wifi className="h-3 w-3" />}
                            {isOnline ? 'Offline' : 'Online'}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ))
      )}

      {/* Asset Maintenance History Modal */}
      <AvaraDialog
        open={Boolean(historyDeviceId)}
        onClose={() => setHistoryDeviceId(null)}
        title={
          historyQuery.data
            ? `Riwayat Pemeliharaan — ${historyQuery.data.device.deviceCode}`
            : 'Riwayat Pemeliharaan Aset'
        }
        subtitle={historyQuery.data?.device.name}
        maxWidthClass="max-w-lg"
      >
        {historyQuery.isLoading ? (
          <div className="space-y-3">
            <div className="skeleton-shimmer h-10 rounded-inner" />
            <div className="skeleton-shimmer h-20 rounded-inner" />
          </div>
        ) : historyQuery.data ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <StatusBadge label={`Total Perbaikan: ${historyQuery.data.totalRepairsCount}`} tone="info" />
              {Object.entries(historyQuery.data.failureBreakdown).map(([k, v]) => (
                <StatusBadge key={k} label={`${k}: ${v}x`} tone="warning" />
              ))}
            </div>
            {historyQuery.data.records.length === 0 ? (
              <p className="rounded-inner border border-avara-border bg-avara-canvas p-4 text-xs text-avara-muted">
                Belum ada riwayat perbaikan tercatat untuk perangkat ini.
              </p>
            ) : (
              <div className="space-y-2.5">
                {historyQuery.data.records.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-inner border border-avara-border bg-avara-canvas p-3.5 text-xs"
                  >
                    <div className="flex justify-between font-bold text-avara-navy">
                      <span>{r.failureCategory}</span>
                      <span className="font-mono text-[11px] font-normal text-avara-muted">
                        {formatJakartaDateTime(r.resolvedAt)}
                      </span>
                    </div>
                    <p className="mt-1 text-avara-ink">{r.summary}</p>
                    <div className="mt-1.5 text-[11px] text-avara-muted">
                      Teknisi: {r.technician?.fullName ?? '—'} · Tiket: {r.ticket?.ticketNumber ?? '—'}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-avara-muted">Gagal memuat riwayat perangkat.</p>
        )}
      </AvaraDialog>
    </div>
  );
}
