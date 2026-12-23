'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, QrCode, Radio, RefreshCw, ShieldAlert, Trash2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { io } from 'socket.io-client';
import { apiRequest, formatJakartaDateTime } from '@/lib/api';
import type { CurrentStaffUser } from './app-shell';
import { StatusBadge, type BadgeTone } from './status-badge';

interface AccessPointRow {
  id: string;
  code: string;
  name: string;
  locationLabel: string;
  hasDoorSensor: boolean;
  unit: { id: string; unitCode: string; occupancyMode: string } | null;
  device: {
    id: string;
    deviceCode: string;
    integrationMode: string;
    lifecycleStatus: string;
    hasDoorSensor: boolean;
  };
}

interface CredentialRow {
  id: string;
  credentialRef: string;
  method: string;
  status: string;
  startsAt: string;
  endsAt: string | null;
  user: { id: string; fullName: string; email: string };
  unit: { id: string; unitCode: string } | null;
  accessPoint: { id: string; code: string; name: string } | null;
}

interface AccessEventRow {
  id: string;
  accessPointId: string;
  accessPointName: string;
  actorName: string | null;
  method: string;
  decision: 'GRANTED' | 'DENIED';
  progress: string;
  hasDoorSensor: boolean;
  reasonCode: string;
  integrationMode: string;
  occurredAt: string;
}

function decisionTone(d: string): BadgeTone {
  return d === 'GRANTED' ? 'success' : 'danger';
}

function progressTone(p: string): BadgeTone {
  if (p === 'DOOR_OPEN_CONFIRMED') return 'success';
  if (p === 'DEVICE_ACKNOWLEDGED' || p === 'UNLOCK_COMMAND_SENT') return 'info';
  if (p === 'TIMEOUT') return 'warning';
  return 'danger';
}

function wsOriginFromApiUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_URL ?? '';
  try {
    return new URL(raw).origin;
  } catch {
    return typeof window !== 'undefined' ? window.location.origin : '';
  }
}

export function AccessControlPanel({ user }: { user: CurrentStaffUser }) {
  const qc = useQueryClient();
  const canManageCreds = user.permissions.includes('credentials:manage');
  const canEmergency = user.permissions.includes('access:emergency:execute');

  const [wsConnected, setWsConnected] = useState(false);
  const [liveEventsMap, setLiveEventsMap] = useState<Map<string, AccessEventRow>>(new Map());
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'danger'; msg: string } | null>(null);

  // Simulator QR Scanner tester
  const [scanApId, setScanApId] = useState('');
  const [scanToken, setScanToken] = useState('');

  // Emergency Access form
  const [emgApId, setEmgApId] = useState('');
  const [emgReason, setEmgReason] = useState('');
  const [emgDuration, setEmgDuration] = useState(30);

  const pointsQuery = useQuery({
    queryKey: ['access-points'],
    queryFn: () => apiRequest<AccessPointRow[]>('/access/points'),
  });

  const credsQuery = useQuery({
    queryKey: ['access-credentials'],
    queryFn: () => apiRequest<CredentialRow[]>('/access/credentials'),
  });

  const eventsQuery = useQuery({
    queryKey: ['access-events'],
    queryFn: () => apiRequest<AccessEventRow[]>('/access/events?limit=30'),
  });

  // Merge initial HTTP fetch into Map<id, Event> for deduplicated real-time stream
  useEffect(() => {
    if (!eventsQuery.data) return;
    setLiveEventsMap((prev) => {
      const next = new Map(prev);
      for (const ev of eventsQuery.data) {
        next.set(ev.id, ev);
      }
      return next;
    });
  }, [eventsQuery.data]);

  // Real-time WebSocket subscription (/ws/events) with deduplication
  useEffect(() => {
    const origin = wsOriginFromApiUrl();
    if (!origin) return;
    const socket = io(origin, {
      path: '/ws/events',
      withCredentials: true,
      transports: ['websocket', 'polling'],
    });

    socket.on('connect', () => setWsConnected(true));
    socket.on('disconnect', () => setWsConnected(false));
    socket.on('access:event', (payload: AccessEventRow) => {
      setLiveEventsMap((prev) => {
        const next = new Map(prev);
        next.set(payload.id, payload);
        return next;
      });
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  const sortedEvents = [...liveEventsMap.values()].sort(
    (a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime(),
  );

  const revokeMut = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/access/credentials/${id}?reason=Revoked+from+AVARA+Management`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      setFeedback({ tone: 'success', msg: 'Kredensial dan seluruh token QR aktif terkait berhasil dicabut instan.' });
      void qc.invalidateQueries({ queryKey: ['access-credentials'] });
    },
    onError: (e: Error) => setFeedback({ tone: 'danger', msg: e.message }),
  });

  const scanQrMut = useMutation({
    mutationFn: (payload: { token: string; accessPointId: string; controllerDeviceId: string }) =>
      apiRequest<{ honestMessage: string; progress: string }>('/access/qr/validate', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setScanToken('');
      setFeedback({ tone: 'success', msg: `[${res.progress}] ${res.honestMessage}` });
      void qc.invalidateQueries({ queryKey: ['access-events'] });
    },
    onError: (e: Error) => {
      setFeedback({ tone: 'danger', msg: e.message });
      void qc.invalidateQueries({ queryKey: ['access-events'] });
    },
  });

  const emergencyMut = useMutation({
    mutationFn: (payload: { accessPointId: string; reason: string; durationSeconds: number }) =>
      apiRequest<{ progress: string; accessPointCode: string }>('/access/emergency', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setEmgReason('');
      setFeedback({
        tone: 'success',
        msg: `Emergency Access pada ${res.accessPointCode} tereksekusi (${res.progress}) dan tercatat di audit log.`,
      });
      void qc.invalidateQueries({ queryKey: ['access-events'] });
    },
    onError: (e: Error) => setFeedback({ tone: 'danger', msg: e.message }),
  });

  const defaultAp = pointsQuery.data?.[0];

  function handleSimulateScan(e: FormEvent) {
    e.preventDefault();
    const ap =
      pointsQuery.data?.find((p) => p.id === (scanApId || defaultAp?.id)) ?? defaultAp;
    if (!ap) return;
    scanQrMut.mutate({
      token: scanToken.trim(),
      accessPointId: ap.id,
      controllerDeviceId: ap.device.id,
    });
  }

  function handleEmergencySubmit(e: FormEvent) {
    e.preventDefault();
    const apId = emgApId || defaultAp?.id || '';
    if (!apId) return;
    emergencyMut.mutate({
      accessPointId: apId,
      reason: emgReason.trim(),
      durationSeconds: Number(emgDuration),
    });
  }

  return (
    <div className="space-y-6">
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

      {/* Access Points Cards */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-avara-navy">
            <KeyRound className="h-4 w-4" />
            Titik Akses Terdaftar (Access Points)
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge
              label={wsConnected ? 'Live WS Connected' : 'WS Reconnecting'}
              tone={wsConnected ? 'success' : 'warning'}
            />
            <button
              type="button"
              onClick={() => {
                void pointsQuery.refetch();
                void credsQuery.refetch();
                void eventsQuery.refetch();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-avara-border bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-avara-subtle"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Segarkan
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {(pointsQuery.data ?? []).map((ap) => (
            <div key={ap.id} className="rounded-xl border border-avara-border bg-white p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-mono text-xs font-semibold text-gray-500">{ap.code}</div>
                  <div className="mt-0.5 text-sm font-semibold text-avara-navy">{ap.name}</div>
                </div>
                <StatusBadge label={ap.device.integrationMode} tone="info" />
              </div>
              <div className="mt-2 text-xs text-gray-600">{ap.locationLabel}</div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <StatusBadge
                  label={ap.device.lifecycleStatus}
                  tone={ap.device.lifecycleStatus === 'ONLINE' ? 'success' : 'neutral'}
                />
                <StatusBadge
                  label={ap.hasDoorSensor ? 'Sensor Pintu: Aktif' : 'Tanpa Sensor Pintu'}
                  tone={ap.hasDoorSensor ? 'success' : 'warning'}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Two-column Tools: QR Scanner Simulator & Emergency Override */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleSimulateScan}
          className="space-y-3 rounded-xl border border-avara-border bg-white p-5"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-avara-navy">
            <QrCode className="h-4 w-4" />
            Simulator QR Scanner Pintu (Atomic One-Time Validation)
          </div>
          <p className="text-xs text-gray-500">
            Uji validasi token Dynamic QR secara langsung melalui controller terdaftar.
          </p>
          <div>
            <label className="block text-xs font-semibold text-gray-700">Titik Pintu</label>
            <select
              value={scanApId || defaultAp?.id || ''}
              onChange={(e) => setScanApId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            >
              {(pointsQuery.data ?? []).map((ap) => (
                <option key={ap.id} value={ap.id}>
                  {ap.code} — {ap.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700">Opaque QR Token</label>
            <input
              required
              placeholder="Tempel token avq_..."
              value={scanToken}
              onChange={(e) => setScanToken(e.target.value)}
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 font-mono text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={scanQrMut.isPending}
            className="h-10 w-full rounded-lg bg-avara-navy text-xs font-semibold text-white hover:bg-avara-navy-hover disabled:opacity-60"
          >
            {scanQrMut.isPending ? 'Memvalidasi QR...' : 'Validasi Scan QR (Simulator)'}
          </button>
        </form>

        {canEmergency && (
          <form
            onSubmit={handleEmergencySubmit}
            className="space-y-3 rounded-xl border border-[#FECDCA] bg-[#FEF3F2] p-5"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-[#B42318]">
              <ShieldAlert className="h-4 w-4" />
              Emergency Access Override (Wajib Alasan + Audit Trail)
            </div>
            <p className="text-xs text-[#7F1D1D]">
              Setiap aktivasi darurat mencatat identitas pelaku, waktu, alasan tertulis, dan tidak menggantikan jalur evakuasi bangunan.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#7F1D1D]">Titik Akses</label>
                <select
                  value={emgApId || defaultAp?.id || ''}
                  onChange={(e) => setEmgApId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#FECDCA] bg-white px-3 py-2 text-xs"
                >
                  {(pointsQuery.data ?? []).map((ap) => (
                    <option key={ap.id} value={ap.id}>
                      {ap.code} — {ap.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#7F1D1D]">Durasi (dtk)</label>
                <input
                  type="number"
                  min={5}
                  max={300}
                  value={emgDuration}
                  onChange={(e) => setEmgDuration(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-[#FECDCA] bg-white px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#7F1D1D]">
                Alasan Wajib (min. 10 karakter)
              </label>
              <input
                required
                minLength={10}
                placeholder="Mis. Pendampingan medis darurat atas permintaan penghuni unit..."
                value={emgReason}
                onChange={(e) => setEmgReason(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#FECDCA] bg-white px-3 py-2 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={emgReason.trim().length < 10 || emergencyMut.isPending}
              className="h-10 w-full rounded-lg bg-[#B42318] text-xs font-semibold text-white disabled:opacity-50"
            >
              {emergencyMut.isPending ? 'Mengeksekusi...' : 'Jalankan Emergency Access Ter-Audit'}
            </button>
          </form>
        )}
      </div>

      {/* Live Access Events Table */}
      <section className="rounded-xl border border-avara-border bg-white">
        <div className="flex items-center justify-between border-b border-avara-border px-5 py-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-avara-navy">
            <Radio className="h-4 w-4 text-[#067647]" />
            Live Access Events ({sortedEvents.length})
          </div>
          <span className="text-xs text-gray-500">Sinkronisasi real-time WebSocket + deduplikasi</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-avara-border bg-avara-subtle text-xs uppercase text-gray-600">
              <tr>
                <th className="px-5 py-3 font-semibold">Waktu (WIB)</th>
                <th className="px-5 py-3 font-semibold">Titik Akses</th>
                <th className="px-5 py-3 font-semibold">Pengguna</th>
                <th className="px-5 py-3 font-semibold">Keputusan</th>
                <th className="px-5 py-3 font-semibold">Status Perangkat (Jujur)</th>
                <th className="px-5 py-3 font-semibold">Alasan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-avara-border">
              {sortedEvents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-sm text-gray-500">
                    Belum ada event akses pintu tercatat.
                  </td>
                </tr>
              ) : (
                sortedEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td className="whitespace-nowrap px-5 py-3 font-mono text-xs tabular-nums text-gray-600">
                      {formatJakartaDateTime(ev.occurredAt)}
                    </td>
                    <td className="px-5 py-3 font-medium text-avara-navy">{ev.accessPointName}</td>
                    <td className="px-5 py-3 text-gray-700">{ev.actorName ?? 'Unknown'}</td>
                    <td className="px-5 py-3">
                      <StatusBadge label={ev.decision} tone={decisionTone(ev.decision)} />
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge label={ev.progress} tone={progressTone(ev.progress)} />
                    </td>
                    <td className="px-5 py-3 font-mono text-xs text-gray-600">{ev.reasonCode}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Credentials Table */}
      <section className="rounded-xl border border-avara-border bg-white">
        <div className="border-b border-avara-border px-5 py-4 text-sm font-semibold text-avara-navy">
          Access Credentials ({credsQuery.data?.length ?? 0})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-avara-border bg-avara-subtle text-xs uppercase text-gray-600">
              <tr>
                <th className="px-5 py-3 font-semibold">Ref</th>
                <th className="px-5 py-3 font-semibold">Pengguna</th>
                <th className="px-5 py-3 font-semibold">Metode</th>
                <th className="px-5 py-3 font-semibold">Scope Unit/Pintu</th>
                <th className="px-5 py-3 font-semibold">Status</th>
                <th className="px-5 py-3 font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-avara-border">
              {(credsQuery.data ?? []).map((c) => (
                <tr key={c.id}>
                  <td className="px-5 py-3 font-mono text-xs font-semibold text-avara-navy">
                    {c.credentialRef}
                  </td>
                  <td className="px-5 py-3">
                    <div className="font-medium text-gray-900">{c.user.fullName}</div>
                    <div className="text-xs text-gray-500">{c.user.email}</div>
                  </td>
                  <td className="px-5 py-3 font-mono text-xs text-gray-700">{c.method}</td>
                  <td className="px-5 py-3 text-xs text-gray-600">
                    {c.accessPoint?.code ?? (c.unit ? `Unit ${c.unit.unitCode}` : 'Common')}
                  </td>
                  <td className="px-5 py-3">
                    <StatusBadge
                      label={c.status}
                      tone={c.status === 'ACTIVE' ? 'success' : 'danger'}
                    />
                  </td>
                  <td className="px-5 py-3">
                    {c.status === 'ACTIVE' && canManageCreds ? (
                      <button
                        type="button"
                        onClick={() => revokeMut.mutate(c.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#FECDCA] bg-[#FEF3F2] px-2.5 py-1 text-xs font-medium text-[#B42318]"
                      >
                        <Trash2 className="h-3 w-3" />
                        Revoke
                      </button>
                    ) : (
                      <span className="text-xs text-gray-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
