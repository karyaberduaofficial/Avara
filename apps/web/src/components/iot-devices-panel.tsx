'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Cpu, Power, RefreshCw, Shield, Wifi, WifiOff, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { apiRequest, formatJakartaDateTime } from '@/lib/api';
import type { CurrentStaffUser } from './app-shell';
import { StatusBadge, type BadgeTone } from './status-badge';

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

export function IotDevicesPanel({ user }: { user: CurrentStaffUser }) {
  const qc = useQueryClient();
  const canManage = user.permissions.includes('devices:manage');
  const [devicesMap, setDevicesMap] = useState<Map<string, DeviceItem>>(new Map());
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'danger'; msg: string } | null>(null);

  const devicesQuery = useQuery({
    queryKey: ['iot-devices'],
    queryFn: () => apiRequest<DevicesListResponse>('/devices'),
  });

  useEffect(() => {
    if (!devicesQuery.data) return;
    setDevicesMap(new Map(devicesQuery.data.devices.map((d) => [d.id, d])));
  }, [devicesQuery.data]);

  // Real-time WebSocket sync for device:state & device:command
  useEffect(() => {
    const origin = wsOriginFromApiUrl();
    if (!origin) return;
    const socket = io(origin, {
      path: '/ws/events',
      withCredentials: true,
      transports: ['websocket', 'polling'],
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
      setFeedback({ tone: 'success', msg: 'Status lifecycle perangkat diperbarui.' });
      void qc.invalidateQueries({ queryKey: ['iot-devices'] });
    },
    onError: (e: Error) => setFeedback({ tone: 'danger', msg: e.message }),
  });

  const commandMut = useMutation({
    mutationFn: ({ deviceId, nextPower }: { deviceId: string; nextPower: boolean }) =>
      apiRequest<{ status: string }>(`/devices/${deviceId}/commands`, {
        method: 'POST',
        body: JSON.stringify({
          command: 'SET_POWER',
          payload: { value: nextPower },
          idempotencyKey: `web_${deviceId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        }),
      }),
    onSuccess: (res) => {
      setFeedback({ tone: 'success', msg: `Hasil eksekusi perintah perangkat: ${res.status}` });
      void qc.invalidateQueries({ queryKey: ['iot-devices'] });
    },
    onError: (e: Error) => setFeedback({ tone: 'danger', msg: e.message }),
  });

  const devices = [...devicesMap.values()];
  const mqttHealth = devicesQuery.data?.mqttHealth;

  return (
    <div className="space-y-5">
      {feedback && (
        <div
          role="status"
          className={`flex items-center justify-between rounded-lg border px-4 py-3 text-sm ${
            feedback.tone === 'success'
              ? 'border-[#ABEFC6] bg-[#ECFDF3] text-[#067647]'
              : 'border-[#FECDCA] bg-[#FEF3F2] text-[#B42318]'
          }`}
        >
          <span>{feedback.msg}</span>
          <button type="button" onClick={() => setFeedback(null)} aria-label="Tutup">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* MQTT Broker & Simulator Gateway Health Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-avara-border bg-white px-5 py-4">
        <div className="flex items-center gap-3">
          <Cpu className="h-5 w-5 text-avara-navy" />
          <div>
            <div className="text-sm font-semibold text-avara-navy">
              IoT Device Registry & MQTT Gateway Monitor
            </div>
            <div className="text-xs text-gray-500">
              Status perangkat dan perintah ditampilkan secara akurat sesuai ACK aktual broker MQTT.
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge
            label={mqttHealth?.mqttConnected ? 'MQTT Broker: Connected' : 'MQTT Broker: Offline'}
            tone={mqttHealth?.mqttConnected ? 'success' : 'danger'}
          />
          <StatusBadge
            label={`${Object.keys(mqttHealth?.gateways ?? {}).length} Active Gateway`}
            tone="info"
          />
          <button
            type="button"
            onClick={() => void devicesQuery.refetch()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-avara-border bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-avara-subtle"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Segarkan
          </button>
        </div>
      </div>

      {/* Devices Table */}
      <section className="rounded-xl border border-avara-border bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-avara-border bg-avara-subtle text-xs uppercase text-gray-600">
              <tr>
                <th className="px-5 py-3 font-semibold">Perangkat</th>
                <th className="px-5 py-3 font-semibold">Lokasi</th>
                <th className="px-5 py-3 font-semibold">Mode & Status</th>
                <th className="px-5 py-3 font-semibold">State Terakhir</th>
                <th className="px-5 py-3 font-semibold">Command Terakhir</th>
                <th className="px-5 py-3 font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-avara-border">
              {devices.map((d) => {
                const powerOn = d.latestState?.power === true;
                const canTogglePower =
                  d.capabilities.includes('SET_POWER') &&
                  !d.isSafetyCritical &&
                  d.lifecycleStatus === 'ONLINE';
                return (
                  <tr key={d.id}>
                    <td className="px-5 py-3">
                      <div className="font-mono text-xs font-semibold text-avara-navy">
                        {d.deviceCode}
                      </div>
                      <div className="text-xs text-gray-700">{d.name}</div>
                    </td>
                    <td className="px-5 py-3 text-xs text-gray-600">
                      {d.unit ? `Unit ${d.unit.unitCode}` : d.area?.name ?? 'Building'}
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex flex-wrap gap-1">
                        <StatusBadge label={d.integrationMode} tone="info" />
                        <StatusBadge label={d.lifecycleStatus} tone={lifecycleTone(d.lifecycleStatus)} />
                        {d.isSafetyCritical && <StatusBadge label="SAFETY PROTECTED" tone="warning" />}
                      </div>
                    </td>
                    <td className="px-5 py-3">
                      <div className="font-mono text-[11px] text-gray-700">
                        {JSON.stringify(d.latestState)}
                      </div>
                      {d.lastSeenAt && (
                        <div className="font-mono text-[10px] tabular-nums text-gray-400">
                          {formatJakartaDateTime(d.lastSeenAt)}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      {d.lastCommand ? (
                        <StatusBadge
                          label={`${d.lastCommand.command}: ${d.lastCommand.status}`}
                          tone={
                            d.lastCommand.status === 'SUCCEEDED'
                              ? 'success'
                              : d.lastCommand.status === 'TIMEOUT'
                                ? 'warning'
                                : d.lastCommand.status === 'FAILED'
                                  ? 'danger'
                                  : 'info'
                          }
                        />
                      ) : (
                        <span className="text-xs text-gray-400">—</span>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-1.5">
                        {d.isSafetyCritical ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#B54708]">
                            <Shield className="h-3.5 w-3.5" />
                            Protected
                          </span>
                        ) : (
                          <>
                            {d.capabilities.includes('SET_POWER') && (
                              <button
                                type="button"
                                disabled={!canTogglePower || commandMut.isPending}
                                onClick={() =>
                                  commandMut.mutate({ deviceId: d.id, nextPower: !powerOn })
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-avara-border bg-avara-canvas px-2.5 py-1 text-xs font-medium text-avara-navy hover:bg-avara-subtle disabled:cursor-not-allowed disabled:opacity-45"
                              >
                                <Power className="h-3 w-3" />
                                {powerOn ? 'Matikan' : 'Nyalakan'}
                              </button>
                            )}
                            {canManage && (
                              <button
                                type="button"
                                onClick={() =>
                                  toggleStatusMut.mutate({
                                    deviceId: d.id,
                                    nextStatus: d.lifecycleStatus === 'ONLINE' ? 'OFFLINE' : 'ONLINE',
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-avara-border px-2 py-1 text-[11px] font-medium text-gray-600 hover:bg-avara-subtle"
                                title="Simulasikan status ONLINE/OFFLINE"
                              >
                                {d.lifecycleStatus === 'ONLINE' ? (
                                  <WifiOff className="h-3 w-3" />
                                ) : (
                                  <Wifi className="h-3 w-3" />
                                )}
                                {d.lifecycleStatus === 'ONLINE' ? 'Set Offline' : 'Set Online'}
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
