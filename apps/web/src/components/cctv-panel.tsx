'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Check, Eye, Lock, Play, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { useState } from 'react';
import { apiRequest, formatJakartaDateTime } from '@/lib/api';
import type { CurrentStaffUser } from './app-shell';
import { SmartImage } from './smart-image';
import { StatusBadge, type BadgeTone } from './status-badge';
import { useToast } from './toast-provider';

interface CameraItem {
  id: string;
  cameraCode: string;
  cameraName: string;
  privacyZone: string;
  integrationMode: string;
  canWatchStream: boolean;
  streamPolicyNote: string;
  area: { code: string; name: string } | null;
  ownerUnit: { unitCode: string; occupancyMode: string } | null;
}

interface StreamSession {
  cameraId: string;
  cameraCode: string;
  cameraName: string;
  privacyZone: string;
  integrationMode: string;
  isLiveStream: boolean;
  overlayLabel: string;
  streamUrl: string;
  expiresInSeconds: number;
  expiresAtUtc: string;
  adapterName: string;
}

interface FootageRequestRow {
  id: string;
  requestNumber: string;
  reason: string;
  rangeStartsAt: string;
  rangeEndsAt: string;
  status: string;
  reviewNote: string | null;
  camera: { cameraCode: string; cameraName: string };
  requester: { fullName: string; email: string };
}

interface CctvLogRow {
  id: string;
  action: string;
  result: 'SUCCESS' | 'DENIED' | 'FAILURE';
  reasonCode: string;
  accessedAt: string;
  camera: { cameraCode: string; cameraName: string; privacyZone: string };
  user: { fullName: string; email: string };
}

function zoneTone(zone: string): BadgeTone {
  if (zone === 'PRIVATE_UNIT') return 'gold';
  if (zone === 'COMMON_RESTRICTED') return 'info';
  if (zone === 'PROHIBITED_PRIVATE') return 'danger';
  return 'success';
}

function cameraThumbnail(cam: CameraItem): string {
  const key = `${cam.cameraCode} ${cam.cameraName} ${cam.privacyZone}`.toLowerCase();
  if (key.includes('lobby') || cam.privacyZone.startsWith('COMMON')) {
    return '/images/cctv-lobby.jpg';
  }
  if (key.includes('12b')) {
    return '/images/hero-residence.jpg';
  }
  return '/images/cctv-unit-living.jpg';
}

export function CctvPanel({ user }: { user: CurrentStaffUser }) {
  const qc = useQueryClient();
  const { notify } = useToast();
  const canReviewFootage = user.permissions.includes('cctv:footage:review');

  const [activeSession, setActiveSession] = useState<StreamSession | null>(null);
  const [busy, setBusy] = useState(false);

  const camerasQuery = useQuery({
    queryKey: ['cctv-cameras'],
    queryFn: () => apiRequest<CameraItem[]>('/cctv/cameras'),
  });

  const requestsQuery = useQuery({
    queryKey: ['cctv-footage-requests'],
    queryFn: () => apiRequest<FootageRequestRow[]>('/cctv/footage-requests'),
  });

  const logsQuery = useQuery({
    queryKey: ['cctv-access-logs'],
    queryFn: () => apiRequest<CctvLogRow[]>('/cctv/access-logs'),
  });

  async function handleOpenStream(cameraId: string) {
    setBusy(true);
    try {
      const session = await apiRequest<StreamSession>(`/cctv/cameras/${cameraId}/session`, {
        method: 'POST',
        body: '{}',
      });
      setActiveSession(session);
      notify(`Sesi Protected Demo Footage dibuka (${session.cameraCode}).`, 'info');
      await qc.invalidateQueries({ queryKey: ['cctv-access-logs'] });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Akses CCTV ditolak oleh kebijakan privasi.', 'danger');
      await qc.invalidateQueries({ queryKey: ['cctv-access-logs'] });
    } finally {
      setBusy(false);
    }
  }

  async function handleReviewRequest(id: string, decision: 'APPROVE' | 'REJECT') {
    setBusy(true);
    try {
      await apiRequest(`/cctv/footage-requests/${id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({
          decision,
          reviewNote:
            decision === 'APPROVE'
              ? 'Disetujui sesuai kebijakan privasi CCTV AVARA Residence.'
              : 'Ditolak karena di luar lingkup insiden.',
        }),
      });
      notify(`Permintaan rekaman berhasil di-${decision}.`, 'success');
      await qc.invalidateQueries({ queryKey: ['cctv-footage-requests'] });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal meninjau permintaan.', 'danger');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Privacy Architecture Notice */}
      <div className="flex items-start gap-3.5 rounded-card border border-[#C2D9F5] bg-[#EFF5FC] p-5 text-xs text-[#1D4E89] shadow-card">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-avara-navy text-avara-gold-accent">
          <ShieldCheck className="h-4.5 w-4.5" />
        </div>
        <div>
          <div className="text-sm font-bold text-avara-navy">
            CCTV Privacy Engine — Protected Demo Mode
          </div>
          <p className="mt-1 leading-relaxed text-avara-ink/80">
            Zona <code className="font-mono font-semibold">PROHIBITED_PRIVATE</code> ditolak permanen
            di level database. Admin/Staf <strong>tidak dapat</strong> membuka stream kamera{' '}
            <code className="font-mono font-semibold">PRIVATE_UNIT</code>. Seluruh media tersimpan di
            bucket MinIO privat dan diputar lewat signed URL singkat bertanda permanen{' '}
            <strong>DEMO FOOTAGE</strong>.
          </p>
        </div>
      </div>

      {/* Theater-Grade Protected Demo Footage Player */}
      {activeSession && (
        <section className="overflow-hidden rounded-card border border-avara-navy bg-avara-navy-deep text-white shadow-elevated">
          <div className="flex items-center justify-between border-b border-white/10 px-6 py-3.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <Camera className="h-4 w-4 text-avara-gold-accent" />
              <span className="font-mono text-xs font-bold text-avara-gold-bg">
                {activeSession.cameraCode}
              </span>
              <span className="text-sm font-bold">{activeSession.cameraName}</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveSession(null)}
              className="rounded-lg p-1.5 text-slate-300 transition hover:bg-white/10 hover:text-white"
              aria-label="Tutup pemutar CCTV"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="relative bg-black">
            {/* Permanent non-removable DEMO FOOTAGE watermark (FR-CCTV-008) */}
            <div className="pointer-events-none absolute left-4 top-4 z-10 flex items-center gap-2 rounded-lg border border-[#FBCAC5] bg-avara-coral/95 px-3 py-1.5 text-[11px] font-bold tracking-wider text-white shadow-lg">
              <span className="h-2 w-2 rounded-full bg-white" />
              <span>{activeSession.overlayLabel}</span>
            </div>
            <div className="pointer-events-none absolute right-4 top-4 z-10 rounded-lg border border-white/15 bg-avara-navy-deep/80 px-3 py-1.5 font-mono text-[11px] text-avara-gold-bg backdrop-blur-sm">
              MODE: {activeSession.integrationMode} · TTL {activeSession.expiresInSeconds}s
            </div>

            <video
              key={activeSession.streamUrl}
              src={activeSession.streamUrl}
              controls
              autoPlay
              muted
              loop
              playsInline
              className="mx-auto max-h-[440px] w-full object-contain"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-3 text-[11px] text-slate-300">
            <span>
              Adapter: {activeSession.adapterName} · Live Stream: {String(activeSession.isLiveStream)}
            </span>
            <span className="font-mono">
              Signed URL kedaluwarsa: {formatJakartaDateTime(activeSession.expiresAtUtc)} WIB
            </span>
          </div>
        </section>
      )}

      {/* Realistic Architectural Camera Monitoring Grid */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-avara-navy">Camera Monitoring Grid &amp; Privacy Matrix</h2>
            <p className="text-xs text-avara-muted">
              Akses pemutaran mengikuti matriks izin role dan status privasi masing-masing zona.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void camerasQuery.refetch()}
            className="inline-flex h-9 items-center gap-1.5 rounded-inner border border-avara-border bg-white px-3 text-xs font-semibold text-avara-navy hover:bg-avara-subtle"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Segarkan
          </button>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {(camerasQuery.data ?? []).map((cam) => (
            <article key={cam.id} className="avara-surface group flex flex-col overflow-hidden">
              {/* Realistic Camera Feed Preview */}
              <div className="relative aspect-video w-full overflow-hidden bg-avara-navy-deep">
                <SmartImage
                  src={cameraThumbnail(cam)}
                  alt={cam.cameraName}
                  fallbackLabel={cam.cameraCode}
                  className={`h-full w-full object-cover transition duration-500 ${
                    cam.canWatchStream
                      ? 'group-hover:scale-[1.03]'
                      : 'scale-105 opacity-45 blur-[4px]'
                  }`}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-avara-navy-deep/85 via-transparent to-avara-navy-deep/55" />

                {/* Top Overlay Indicators */}
                <div className="absolute left-3 right-3 top-3 flex items-center justify-between gap-2">
                  <span className="rounded-md bg-avara-navy-deep/80 px-2 py-0.5 font-mono text-[10px] font-bold text-avara-gold-bg backdrop-blur-sm">
                    {cam.cameraCode}
                  </span>
                  <span className="rounded-md border border-[#FDE09B]/60 bg-[#A84E08]/90 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                    DEMO FOOTAGE
                  </span>
                </div>

                {/* Center Play or Privacy Lock Badge */}
                <div className="absolute inset-0 flex items-center justify-center">
                  {cam.canWatchStream ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleOpenStream(cam.id)}
                      aria-label={`Putar demo footage ${cam.cameraName}`}
                      className="flex h-12 w-12 items-center justify-center rounded-full border border-white/30 bg-avara-navy/85 text-avara-gold-bg shadow-lg backdrop-blur-sm transition group-hover:scale-105 group-hover:bg-avara-navy"
                    >
                      <Play className="ml-0.5 h-5 w-5" />
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5 rounded-full border border-white/25 bg-avara-navy-deep/85 px-3.5 py-1.5 text-[11px] font-bold text-avara-gold-bg backdrop-blur-sm">
                      <Lock className="h-3.5 w-3.5" />
                      Privasi Unit Terkunci
                    </div>
                  )}
                </div>

                {/* Bottom Location Info */}
                <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2 text-white">
                  <div className="truncate text-xs font-bold">{cam.cameraName}</div>
                  <StatusBadge label={cam.privacyZone} tone={zoneTone(cam.privacyZone)} />
                </div>
              </div>

              <div className="flex flex-1 flex-col justify-between space-y-3 p-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {cam.ownerUnit && (
                      <StatusBadge label={`Unit ${cam.ownerUnit.unitCode}`} tone="gold" />
                    )}
                    {cam.area && <StatusBadge label={cam.area.name} tone="neutral" />}
                    <StatusBadge label="ONLINE · DEMO" tone="success" />
                  </div>
                  <p className="text-[11px] leading-relaxed text-avara-muted">
                    {cam.streamPolicyNote}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleOpenStream(cam.id)}
                  className={`inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-inner px-3 text-xs font-semibold transition ${
                    cam.canWatchStream
                      ? 'bg-avara-navy text-white hover:bg-avara-navy-hover'
                      : 'border border-avara-border bg-avara-canvas text-avara-muted hover:bg-avara-subtle hover:text-avara-navy'
                  }`}
                >
                  {cam.canWatchStream ? (
                    <Eye className="h-3.5 w-3.5" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                  {cam.canWatchStream
                    ? 'Putar Demo Footage (Signed)'
                    : 'Uji Blokir Privasi (Tercatat Audit)'}
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Footage Requests Approval Table */}
      <section className="avara-surface overflow-hidden">
        <div className="border-b border-avara-border px-6 py-4">
          <h2 className="text-sm font-bold text-avara-navy">Permintaan Rekaman Area Umum</h2>
          <p className="text-xs text-avara-muted">
            Penghuni mengajukan permintaan rekaman area umum dan Building Manager meninjau persetujuannya.
          </p>
        </div>
        <div tabIndex={0} role="region" aria-label="Tabel permintaan rekaman CCTV" className="avara-table-region">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-avara-border bg-avara-subtle/80 text-[11px] uppercase tracking-wider text-avara-muted">
              <tr>
                <th className="px-6 py-3 font-semibold">No. Permintaan</th>
                <th className="px-6 py-3 font-semibold">Kamera</th>
                <th className="px-6 py-3 font-semibold">Pemohon / Alasan</th>
                <th className="px-6 py-3 font-semibold">Status</th>
                <th className="px-6 py-3 font-semibold">Tindakan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-avara-border/70">
              {(requestsQuery.data ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-8 text-center text-sm text-avara-muted">
                    Belum ada permintaan rekaman CCTV.
                  </td>
                </tr>
              ) : (
                (requestsQuery.data ?? []).map((req) => (
                  <tr key={req.id} className="hover:bg-avara-canvas/70">
                    <td className="px-6 py-3.5 font-mono font-bold text-avara-navy">
                      {req.requestNumber}
                    </td>
                    <td className="px-6 py-3.5 font-semibold text-avara-ink">
                      {req.camera.cameraName}
                    </td>
                    <td className="px-6 py-3.5">
                      <div className="font-semibold text-avara-ink">{req.requester.fullName}</div>
                      <div className="text-[11px] text-avara-muted">{req.reason}</div>
                    </td>
                    <td className="px-6 py-3.5">
                      <StatusBadge
                        label={req.status}
                        tone={
                          req.status === 'FULFILLED' || req.status === 'APPROVED'
                            ? 'success'
                            : req.status === 'REJECTED'
                              ? 'danger'
                              : 'warning'
                        }
                      />
                    </td>
                    <td className="px-6 py-3.5">
                      {canReviewFootage && req.status === 'SUBMITTED' ? (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReviewRequest(req.id, 'APPROVE')}
                            className="inline-flex items-center gap-1 rounded-lg bg-avara-sage px-3 py-1.5 font-semibold text-white"
                          >
                            <Check className="h-3 w-3" /> Setujui
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReviewRequest(req.id, 'REJECT')}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#FBCAC5] bg-[#FEF3F2] px-3 py-1.5 font-semibold text-avara-coral"
                          >
                            <X className="h-3 w-3" /> Tolak
                          </button>
                        </div>
                      ) : (
                        <span className="text-avara-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Immutable CCTV Access Audit Log */}
      <section className="avara-surface overflow-hidden">
        <div className="border-b border-avara-border px-6 py-4">
          <h2 className="text-sm font-bold text-avara-navy">CCTV Access Audit Log (Append-Only)</h2>
          <p className="text-xs text-avara-muted">
            Mencatat seluruh permintaan sesi kamera yang diizinkan maupun ditolak privasi.
          </p>
        </div>
        <div tabIndex={0} role="region" aria-label="Tabel audit akses CCTV" className="avara-table-region">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-avara-border bg-avara-subtle/80 text-[11px] uppercase tracking-wider text-avara-muted">
              <tr>
                <th className="px-6 py-3 font-semibold">Waktu (WIB)</th>
                <th className="px-6 py-3 font-semibold">Pengguna</th>
                <th className="px-6 py-3 font-semibold">Kamera</th>
                <th className="px-6 py-3 font-semibold">Aksi / Reason</th>
                <th className="px-6 py-3 font-semibold">Hasil</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-avara-border/70">
              {(logsQuery.data ?? []).map((l) => (
                <tr key={l.id} className="hover:bg-avara-canvas/70">
                  <td className="whitespace-nowrap px-6 py-3.5 font-mono text-avara-muted">
                    {formatJakartaDateTime(l.accessedAt)}
                  </td>
                  <td className="px-6 py-3.5 font-semibold text-avara-ink">{l.user.fullName}</td>
                  <td className="px-6 py-3.5 font-mono font-semibold text-avara-navy">
                    {l.camera.cameraCode}
                  </td>
                  <td className="px-6 py-3.5 font-mono text-[11px] text-avara-muted">
                    {l.action} ({l.reasonCode})
                  </td>
                  <td className="px-6 py-3.5">
                    <StatusBadge label={l.result} tone={l.result === 'SUCCESS' ? 'success' : 'danger'} />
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
