'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  DoorOpen,
  KeyRound,
  QrCode,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { io } from 'socket.io-client';
import { apiRequest, formatJakartaDateTime } from '@/lib/api';
import type { CurrentStaffUser } from './app-shell';
import { AvaraDialog } from './avara-dialog';
import { StatusBadge, type BadgeTone } from './status-badge';
import { useToast } from './toast-provider';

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
  const { notify } = useToast();
  const canManageCreds = user.permissions.includes('credentials:manage');
  const canEmergency = user.permissions.includes('access:emergency:execute');

  const [wsConnected, setWsConnected] = useState(false);
  const [liveEventsMap, setLiveEventsMap] = useState<Map<string, AccessEventRow>>(new Map());
  const [eventSearch, setEventSearch] = useState('');
  const [decisionFilter, setDecisionFilter] = useState<'ALL' | 'GRANTED' | 'DENIED'>('ALL');
  const [revokeTarget, setRevokeTarget] = useState<CredentialRow | null>(null);

  // Simulator QR Scanner tester
  const [scanApId, setScanApId] = useState('');
  const [scanToken, setScanToken] = useState('');
  const [demoQrInfo, setDemoQrInfo] = useState<{
    qrPayload: string;
    credentialOwnerName: string;
    accessPointCode: string;
    expiresAt: string;
  } | null>(null);
  const [demoSecondsLeft, setDemoSecondsLeft] = useState(0);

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
    queryFn: () => apiRequest<AccessEventRow[]>('/access/events?limit=40'),
  });

  useEffect(() => {
    if (!eventsQuery.data) return;
    setLiveEventsMap((prev) => {
      const next = new Map(prev);
      for (const ev of eventsQuery.data) next.set(ev.id, ev);
      return next;
    });
  }, [eventsQuery.data]);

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

  const sortedEvents = [...liveEventsMap.values()]
    .filter((ev) => {
      if (decisionFilter !== 'ALL' && ev.decision !== decisionFilter) return false;
      if (!eventSearch.trim()) return true;
      return `${ev.accessPointName} ${ev.actorName ?? ''} ${ev.progress} ${ev.reasonCode}`
        .toLowerCase()
        .includes(eventSearch.toLowerCase());
    })
    .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());

  const revokeMut = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/access/credentials/${id}?reason=Revoked+from+AVARA+Management`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      setRevokeTarget(null);
      notify('Kredensial dan seluruh token Dynamic QR aktif terkait dicabut instan.', 'success');
      void qc.invalidateQueries({ queryKey: ['access-credentials'] });
    },
    onError: (e: Error) => notify(e.message, 'danger'),
  });

  useEffect(() => {
    if (!demoQrInfo) {
      setDemoSecondsLeft(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.floor((new Date(demoQrInfo.expiresAt).getTime() - Date.now()) / 1000));
      setDemoSecondsLeft(rem);
    };
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [demoQrInfo]);

  const issueDemoQrMut = useMutation({
    mutationFn: (accessPointId: string) =>
      apiRequest<{
        qrPayload: string;
        expiresAt: string;
        ttlSeconds: number;
        accessPointCode: string;
        credentialOwnerName: string;
      }>('/access/qr/issue-demo', {
        method: 'POST',
        body: JSON.stringify({ accessPointId, purpose: 'RESIDENT_ENTRY' }),
      }),
    onSuccess: (res) => {
      setScanToken(res.qrPayload);
      setDemoQrInfo({
        qrPayload: res.qrPayload,
        credentialOwnerName: res.credentialOwnerName,
        accessPointCode: res.accessPointCode,
        expiresAt: res.expiresAt,
      });
      notify(
        `Token Dynamic QR aktif (${res.ttlSeconds} detik) diterbitkan untuk ${res.credentialOwnerName}.`,
        'success',
      );
    },
    onError: (e: Error) => notify(e.message, 'danger'),
  });

  const scanQrMut = useMutation({
    mutationFn: (payload: { token: string; accessPointId: string; controllerDeviceId: string }) =>
      apiRequest<{ honestMessage: string; progress: string }>('/access/qr/validate', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setScanToken('');
      setDemoQrInfo(null);
      notify(`[${res.progress}] ${res.honestMessage}`, 'success');
      void qc.invalidateQueries({ queryKey: ['access-events'] });
    },
    onError: (e: Error) => {
      notify(e.message, 'danger');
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
      notify(`Emergency Access ${res.accessPointCode} tereksekusi (${res.progress}) & ter-audit.`, 'success');
      void qc.invalidateQueries({ queryKey: ['access-events'] });
    },
    onError: (e: Error) => notify(e.message, 'danger'),
  });

  const defaultAp = pointsQuery.data?.[0];

  function handleSimulateScan(e: FormEvent) {
    e.preventDefault();
    const ap = pointsQuery.data?.find((p) => p.id === (scanApId || defaultAp?.id)) ?? defaultAp;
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
      {/* Access Points Grid */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-avara-navy">
            <DoorOpen className="h-4 w-4 text-avara-gold" />
            Titik Akses Terdaftar ({pointsQuery.data?.length ?? 0})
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
              className="inline-flex h-9 items-center gap-1.5 rounded-inner border border-avara-border bg-white px-3 text-xs font-semibold text-avara-navy hover:bg-avara-subtle"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Segarkan
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {(pointsQuery.data ?? []).map((ap) => (
            <div key={ap.id} className="avara-surface flex flex-col justify-between p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-mono text-[11px] font-bold tracking-wider text-avara-gold">
                    {ap.code}
                  </div>
                  <div className="mt-1 text-sm font-bold text-avara-navy">{ap.name}</div>
                  <div className="mt-0.5 text-xs text-avara-muted">{ap.locationLabel}</div>
                </div>
                <StatusBadge label={ap.device.integrationMode} tone="info" />
              </div>

              <div className="mt-4 flex flex-wrap gap-1.5 border-t border-avara-border pt-3">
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

      {/* Interactive Operational Tools: QR Validator & Emergency Override */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form onSubmit={handleSimulateScan} className="avara-surface space-y-4 p-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-avara-navy text-avara-gold-accent">
              <QrCode className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-avara-navy">Simulator Scanner Dynamic QR</h2>
              <p className="text-xs text-avara-muted">
                Validasi atomik satu kali pakai melalui controller terdaftar.
              </p>
            </div>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="mb-1.5 block font-semibold text-avara-navy">Titik Pintu</label>
              <select
                value={scanApId || defaultAp?.id || ''}
                onChange={(e) => setScanApId(e.target.value)}
                className="avara-input h-10 w-full px-3 text-xs"
              >
                {(pointsQuery.data ?? []).map((ap) => (
                  <option key={ap.id} value={ap.id}>
                    {ap.code} — {ap.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label className="font-semibold text-avara-navy">Opaque QR Token</label>
                {canManageCreds && (
                  <button
                    type="button"
                    disabled={issueDemoQrMut.isPending || !(scanApId || defaultAp?.id)}
                    onClick={() => issueDemoQrMut.mutate(scanApId || defaultAp?.id || '')}
                    className="inline-flex items-center gap-1 rounded-md border border-avara-gold-border bg-avara-gold-bg px-2.5 py-1 text-[11px] font-semibold text-avara-navy transition hover:bg-avara-gold-border/50 disabled:opacity-50"
                  >
                    <Sparkles className="h-3 w-3 text-avara-gold" />
                    {issueDemoQrMut.isPending ? 'Menerbitkan...' : 'Buat Token Uji (avq_...)'}
                  </button>
                )}
              </div>
              <input
                required
                placeholder="Klik 'Buat Token Uji' atau tempel token avq_..."
                value={scanToken}
                onChange={(e) => setScanToken(e.target.value)}
                className="avara-input h-10 w-full px-3.5 font-mono text-xs"
              />
            </div>
            {demoQrInfo && (
              <div className="flex items-center justify-between gap-2 rounded-inner border border-avara-gold-border bg-avara-gold-bg/60 px-3 py-2 text-[11px] text-avara-navy">
                <div className="min-w-0">
                  <div className="font-semibold">
                    Pemilik: {demoQrInfo.credentialOwnerName} ({demoQrInfo.accessPointCode})
                  </div>
                  <div className="font-mono text-[10px] text-avara-muted">
                    {demoSecondsLeft > 0
                      ? `Berlaku 00:${String(demoSecondsLeft).padStart(2, '0')} · Sekali pakai`
                      : 'Kedaluwarsa — klik Buat Token Uji lagi'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(demoQrInfo.qrPayload);
                    notify('Token avq_ disalin ke clipboard.', 'info');
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-avara-border bg-white px-2 py-1 text-[11px] font-semibold text-avara-navy hover:bg-avara-subtle"
                >
                  <Copy className="h-3 w-3" />
                  Salin
                </button>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={scanQrMut.isPending}
            className="h-10 w-full rounded-inner bg-avara-navy text-xs font-semibold text-white transition hover:bg-avara-navy-hover disabled:opacity-50"
          >
            {scanQrMut.isPending ? 'Memvalidasi QR...' : 'Validasi Scan QR (Simulator)'}
          </button>
        </form>

        {canEmergency && (
          <form
            onSubmit={handleEmergencySubmit}
            className="space-y-4 rounded-card border border-[#FBCAC5] bg-[#FEF3F2]/80 p-6 shadow-card"
          >
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-avara-coral text-white">
                <ShieldAlert className="h-4.5 w-4.5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-avara-coral">Emergency Access Override</h2>
                <p className="text-xs text-[#7F1D1D]">
                  Wajib alasan tertulis &amp; terekam penuh di audit trail. Bukan pengganti jalur evakuasi.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-[#7F1D1D]">Titik Akses</label>
                <select
                  value={emgApId || defaultAp?.id || ''}
                  onChange={(e) => setEmgApId(e.target.value)}
                  className="h-10 w-full rounded-inner border border-[#FBCAC5] bg-white px-3 text-xs text-avara-ink"
                >
                  {(pointsQuery.data ?? []).map((ap) => (
                    <option key={ap.id} value={ap.id}>
                      {ap.code} — {ap.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#7F1D1D]">Durasi (dtk)</label>
                <input
                  type="number"
                  min={5}
                  max={300}
                  value={emgDuration}
                  onChange={(e) => setEmgDuration(Number(e.target.value))}
                  className="h-10 w-full rounded-inner border border-[#FBCAC5] bg-white px-3 font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#7F1D1D]">
                Alasan Wajib (min. 10 karakter)
              </label>
              <input
                required
                minLength={10}
                placeholder="Mis. Pendampingan medis darurat atas permintaan penghuni..."
                value={emgReason}
                onChange={(e) => setEmgReason(e.target.value)}
                className="h-10 w-full rounded-inner border border-[#FBCAC5] bg-white px-3.5 text-xs"
              />
            </div>

            <button
              type="submit"
              disabled={emgReason.trim().length < 10 || emergencyMut.isPending}
              className="h-10 w-full rounded-inner bg-avara-coral text-xs font-semibold text-white transition hover:opacity-95 disabled:opacity-50"
            >
              {emergencyMut.isPending ? 'Mengeksekusi...' : 'Jalankan Emergency Access Ter-Audit'}
            </button>
          </form>
        )}
      </div>

      {/* Access Credentials (NFC & Dynamic QR) */}
      <section className="avara-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-avara-border px-6 py-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-avara-gold" />
            <div>
              <h2 className="text-sm font-bold text-avara-navy">
                Daftar Kredensial NFC &amp; Dynamic QR ({credsQuery.data?.length ?? 0})
              </h2>
              <p className="text-xs text-avara-muted">
                Pencabutan kredensial langsung membatalkan seluruh token QR aktif terkait.
              </p>
            </div>
          </div>
        </div>

        <div tabIndex={0} role="region" aria-label="Tabel kredensial akses" className="avara-table-region">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-avara-border bg-avara-subtle/80 text-[11px] uppercase tracking-wider text-avara-muted">
              <tr>
                <th className="px-6 py-3 font-semibold">Ref</th>
                <th className="px-6 py-3 font-semibold">Pemilik Akses</th>
                <th className="px-6 py-3 font-semibold">Jenis Akses</th>
                <th className="px-6 py-3 font-semibold">Scope Unit / Pintu</th>
                <th className="px-6 py-3 font-semibold">Masa Berlaku</th>
                <th className="px-6 py-3 font-semibold">Status</th>
                <th className="px-6 py-3 font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-avara-border/70 text-xs">
              {(credsQuery.data ?? []).map((c) => (
                <tr key={c.id} className="hover:bg-avara-canvas/70">
                  <td className="px-6 py-3.5 font-mono font-bold text-avara-navy">{c.credentialRef}</td>
                  <td className="px-6 py-3.5">
                    <div className="font-semibold text-avara-ink">{c.user.fullName}</div>
                    <div className="text-[11px] text-avara-muted">{c.user.email}</div>
                  </td>
                  <td className="px-6 py-3.5">
                    <StatusBadge label={c.method} tone={c.method.includes('NFC') ? 'gold' : 'info'} />
                  </td>
                  <td className="px-6 py-3.5 font-mono text-avara-ink">
                    {c.accessPoint?.code ?? (c.unit ? `Unit ${c.unit.unitCode}` : 'Common')}
                  </td>
                  <td className="px-6 py-3.5 font-mono text-[11px] text-avara-muted">
                    {c.endsAt ? formatJakartaDateTime(c.endsAt) : 'Selama Relasi Aktif'}
                  </td>
                  <td className="px-6 py-3.5">
                    <StatusBadge label={c.status} tone={c.status === 'ACTIVE' ? 'success' : 'danger'} />
                  </td>
                  <td className="px-6 py-3.5">
                    {c.status === 'ACTIVE' && canManageCreds ? (
                      <button
                        type="button"
                        onClick={() => setRevokeTarget(c)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#FBCAC5] bg-[#FEF3F2] px-2.5 py-1.5 text-xs font-semibold text-avara-coral hover:bg-red-100"
                      >
                        <Trash2 className="h-3 w-3" />
                        Revoke
                      </button>
                    ) : (
                      <span className="text-avara-muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Live Access Events Log */}
      <section className="avara-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-avara-border px-6 py-4">
          <div className="flex items-center gap-2">
            <Radio className="h-4 w-4 text-avara-sage" />
            <div>
              <h2 className="text-sm font-bold text-avara-navy">
                Live Access Events ({sortedEvents.length})
              </h2>
              <p className="text-xs text-avara-muted">
                Sinkronisasi real-time WebSocket dengan status perangkat jujur 4-tahap.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-avara-muted" />
              <input
                type="search"
                value={eventSearch}
                onChange={(e) => setEventSearch(e.target.value)}
                placeholder="Cari pintu, pengguna..."
                className="avara-input h-9 w-48 pl-8 pr-3 text-xs"
              />
            </div>
            <div className="inline-flex rounded-inner border border-avara-border bg-avara-canvas p-0.5 text-[11px] font-semibold">
              {(['ALL', 'GRANTED', 'DENIED'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setDecisionFilter(f)}
                  className={`rounded-md px-2.5 py-1 transition ${
                    decisionFilter === f ? 'bg-avara-navy text-white' : 'text-avara-muted'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div tabIndex={0} role="region" aria-label="Tabel log akses pintu" className="avara-table-region">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-avara-border bg-avara-subtle/80 text-[11px] uppercase tracking-wider text-avara-muted">
              <tr>
                <th className="px-6 py-3 font-semibold">Waktu (WIB)</th>
                <th className="px-6 py-3 font-semibold">Titik Akses</th>
                <th className="px-6 py-3 font-semibold">Pengguna</th>
                <th className="px-6 py-3 font-semibold">Keputusan</th>
                <th className="px-6 py-3 font-semibold">Status Perangkat</th>
                <th className="px-6 py-3 font-semibold">Kode Alasan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-avara-border/70 text-xs">
              {sortedEvents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-10 text-center text-sm text-avara-muted">
                    Belum ada event akses pintu yang cocok.
                  </td>
                </tr>
              ) : (
                sortedEvents.map((ev) => (
                  <tr key={ev.id} className="hover:bg-avara-canvas/70">
                    <td className="whitespace-nowrap px-6 py-3.5 font-mono tabular-nums text-avara-muted">
                      {formatJakartaDateTime(ev.occurredAt)}
                    </td>
                    <td className="px-6 py-3.5 font-semibold text-avara-navy">{ev.accessPointName}</td>
                    <td className="px-6 py-3.5 text-avara-ink">{ev.actorName ?? 'Unknown'}</td>
                    <td className="px-6 py-3.5">
                      <StatusBadge label={ev.decision} tone={decisionTone(ev.decision)} />
                    </td>
                    <td className="px-6 py-3.5">
                      <StatusBadge label={ev.progress} tone={progressTone(ev.progress)} />
                    </td>
                    <td className="px-6 py-3.5 font-mono text-[11px] text-avara-muted">{ev.reasonCode}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Revoke Credential Confirmation Dialog */}
      <AvaraDialog
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        title="Konfirmasi Cabut Kredensial"
        subtitle="Akses pintu akan dihentikan seketika."
        maxWidthClass="max-w-md"
      >
        {revokeTarget && (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-avara-ink">
              Anda akan mencabut kredensial{' '}
              <strong className="font-mono text-avara-navy">{revokeTarget.credentialRef}</strong> milik{' '}
              <strong>{revokeTarget.user.fullName}</strong> ({revokeTarget.method}). Seluruh token
              Dynamic QR aktif terkait juga akan langsung tidak berlaku.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => setRevokeTarget(null)}
                className="h-10 rounded-inner border border-avara-border px-4 text-xs font-semibold text-avara-ink"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={revokeMut.isPending}
                onClick={() => revokeMut.mutate(revokeTarget.id)}
                className="h-10 rounded-inner bg-avara-coral px-4 text-xs font-semibold text-white disabled:opacity-50"
              >
                {revokeMut.isPending ? 'Mencabut...' : 'Ya, Cabut Kredensial'}
              </button>
            </div>
          </div>
        )}
      </AvaraDialog>
    </div>
  );
}
