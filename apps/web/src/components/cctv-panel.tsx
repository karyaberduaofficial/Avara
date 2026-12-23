'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Check, Eye, Lock, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { useState } from 'react';
import { apiRequest, formatJakartaDateTime } from '@/lib/api';
import type { CurrentStaffUser } from './app-shell';
import { StatusBadge, type BadgeTone } from './status-badge';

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

export function CctvPanel({ user }: { user: CurrentStaffUser }) {
  const qc = useQueryClient();
  const canReviewFootage = user.permissions.includes('cctv:footage:review');
  const [activeSession, setActiveSession] = useState<StreamSession | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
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
    setFeedback(null);
    try {
      const session = await apiRequest<StreamSession>(`/cctv/cameras/${cameraId}/session`, {
        method: 'POST',
        body: '{}',
      });
      setActiveSession(session);
      await qc.invalidateQueries({ queryKey: ['cctv-access-logs'] });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Akses CCTV ditolak.' });
      await qc.invalidateQueries({ queryKey: ['cctv-access-logs'] });
    } finally {
      setBusy(false);
    }
  }

  async function handleReviewRequest(id: string, decision: 'APPROVE' | 'REJECT') {
    setBusy(true);
    setFeedback(null);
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
      setFeedback({ type: 'ok', text: `Permintaan rekaman berhasil di-${decision}.` });
      await qc.invalidateQueries({ queryKey: ['cctv-footage-requests'] });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal meninjau permintaan.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3 rounded-xl border border-[#B2DDFF] bg-[#EFF8FF] p-4 text-xs text-[#175CD3]">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <div className="font-semibold">CCTV Privacy Engine — Protected Demo Mode (FR-CCTV-001..012)</div>
          <p className="mt-0.5">
            Zona <code>PROHIBITED_PRIVATE</code> ditolak permanen. Admin/Staf <strong>tidak dapat</strong> membuka stream kamera <code>PRIVATE_UNIT</code>. Semua media tersimpan pada bucket MinIO privat dan diputar lewat signed URL singkat dengan label permanen <strong>DEMO FOOTAGE</strong>.
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'ok'
              ? 'border-[#ABEFC6] bg-[#ECFDF3] text-[#067647]'
              : 'border-[#FECDCA] bg-[#FEF3F2] text-[#B42318]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Protected Demo Stream Player with Permanent DEMO FOOTAGE Overlay */}
      {activeSession && (
        <section className="overflow-hidden rounded-xl border-2 border-avara-navy bg-[#0B1E36] text-white">
          <div className="flex items-center justify-between border-b border-white/15 px-5 py-3">
            <div className="flex items-center gap-2">
              <Camera className="h-4 w-4 text-[#E6D6B3]" />
              <span className="font-mono text-xs font-semibold">{activeSession.cameraCode}</span>
              <span className="text-sm font-semibold">{activeSession.cameraName}</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveSession(null)}
              className="rounded p-1 text-slate-300 hover:bg-white/10"
              aria-label="Tutup pemutar CCTV"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="relative bg-black">
            {/* Permanent non-removable DEMO FOOTAGE watermark (FR-CCTV-008) */}
            <div className="pointer-events-none absolute left-4 top-4 z-10 flex items-center gap-2 rounded-md border border-[#FECDCA] bg-[#B42318]/90 px-3 py-1.5 text-xs font-bold tracking-wide text-white shadow">
              <span>{activeSession.overlayLabel}</span>
            </div>
            <div className="pointer-events-none absolute right-4 top-4 z-10 rounded bg-black/75 px-2.5 py-1 font-mono text-[11px] text-[#E6D6B3]">
              MODE: {activeSession.integrationMode} · SIGNED TTL {activeSession.expiresInSeconds}s
            </div>

            <video
              key={activeSession.streamUrl}
              src={activeSession.streamUrl}
              controls
              autoPlay
              muted
              loop
              playsInline
              className="mx-auto max-h-[380px] w-full object-contain"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-[11px] text-slate-300">
            <span>Adapter: {activeSession.adapterName} · Status Live Stream: {String(activeSession.isLiveStream)}</span>
            <span className="font-mono">Signed URL kedaluwarsa: {formatJakartaDateTime(activeSession.expiresAtUtc)} WIB</span>
          </div>
        </section>
      )}

      {/* Camera Registry Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-avara-navy">Camera Registry &amp; Privacy Zones</h2>
          <button
            type="button"
            onClick={() => void camerasQuery.refetch()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-avara-border bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-avara-subtle"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Segarkan
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {(camerasQuery.data ?? []).map((cam) => (
            <div key={cam.id} className="flex flex-col justify-between rounded-xl border border-avara-border bg-white p-4 space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-avara-navy">{cam.cameraCode}</span>
                  <StatusBadge label={cam.privacyZone} tone={zoneTone(cam.privacyZone)} />
                </div>
                <div className="text-sm font-semibold text-gray-900">{cam.cameraName}</div>
                <div className="flex flex-wrap gap-1.5">
                  <StatusBadge label="DEMO FOOTAGE" tone="warning" />
                  {cam.ownerUnit && <StatusBadge label={`Unit ${cam.ownerUnit.unitCode}`} tone="neutral" />}
                  {cam.area && <StatusBadge label={cam.area.name} tone="neutral" />}
                </div>
                <p className="pt-1 text-[11px] text-gray-500">{cam.streamPolicyNote}</p>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleOpenStream(cam.id)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition ${
                  cam.canWatchStream
                    ? 'bg-avara-navy text-white hover:opacity-95'
                    : 'border border-avara-border bg-avara-subtle text-gray-600 hover:bg-gray-100'
                }`}
              >
                {cam.canWatchStream ? <Eye className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                {cam.canWatchStream ? 'Putar Demo Footage (Signed)' : 'Uji Blokir Privasi (Audit Log)'}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Footage Requests Approval Table */}
      <section className="rounded-xl border border-avara-border bg-white">
        <div className="border-b border-avara-border px-5 py-4">
          <h2 className="text-sm font-semibold text-avara-navy">Permintaan Rekaman Area Umum (FR-CCTV-011)</h2>
          <p className="text-xs text-gray-500">Penghuni mengajukan permintaan rekaman area umum dan Pengelola meninjau persetujuannya.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-avara-border bg-avara-subtle uppercase text-gray-600">
              <tr>
                <th className="px-5 py-3 font-semibold">No. Permintaan</th>
                <th className="px-5 py-3 font-semibold">Kamera</th>
                <th className="px-5 py-3 font-semibold">Pemohon / Alasan</th>
                <th className="px-5 py-3 font-semibold">Status</th>
                <th className="px-5 py-3 font-semibold">Tindakan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-avara-border">
              {(requestsQuery.data ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-6 text-center text-gray-500">
                    Belum ada permintaan rekaman CCTV.
                  </td>
                </tr>
              ) : (
                (requestsQuery.data ?? []).map((req) => (
                  <tr key={req.id} className="hover:bg-avara-canvas">
                    <td className="px-5 py-3 font-mono font-semibold text-avara-navy">{req.requestNumber}</td>
                    <td className="px-5 py-3">{req.camera.cameraName}</td>
                    <td className="px-5 py-3">
                      <div className="font-medium text-gray-900">{req.requester.fullName}</div>
                      <div className="text-[11px] text-gray-500">{req.reason}</div>
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge
                        label={req.status}
                        tone={req.status === 'FULFILLED' || req.status === 'APPROVED' ? 'success' : req.status === 'REJECTED' ? 'danger' : 'warning'}
                      />
                    </td>
                    <td className="px-5 py-3">
                      {canReviewFootage && req.status === 'SUBMITTED' && (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReviewRequest(req.id, 'APPROVE')}
                            className="inline-flex items-center gap-1 rounded bg-[#067647] px-2.5 py-1 text-white"
                          >
                            <Check className="h-3 w-3" /> Setujui
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReviewRequest(req.id, 'REJECT')}
                            className="inline-flex items-center gap-1 rounded border border-[#FECDCA] px-2.5 py-1 text-[#B42318]"
                          >
                            <X className="h-3 w-3" /> Tolak
                          </button>
                        </div>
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
      <section className="rounded-xl border border-avara-border bg-white">
        <div className="border-b border-avara-border px-5 py-4">
          <h2 className="text-sm font-semibold text-avara-navy">CCTV Access Audit Log (FR-CCTV-010)</h2>
          <p className="text-xs text-gray-500">Mencatat seluruh permintaan sesi yang diizinkan maupun ditolak secara append-only.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-avara-border bg-avara-subtle uppercase text-gray-600">
              <tr>
                <th className="px-5 py-3 font-semibold">Waktu (WIB)</th>
                <th className="px-5 py-3 font-semibold">Pengguna</th>
                <th className="px-5 py-3 font-semibold">Kamera</th>
                <th className="px-5 py-3 font-semibold">Aksi / Reason</th>
                <th className="px-5 py-3 font-semibold">Hasil</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-avara-border">
              {(logsQuery.data ?? []).map((l) => (
                <tr key={l.id} className="hover:bg-avara-canvas">
                  <td className="px-5 py-3 font-mono text-gray-600">{formatJakartaDateTime(l.accessedAt)}</td>
                  <td className="px-5 py-3 text-gray-900">{l.user.fullName}</td>
                  <td className="px-5 py-3 font-mono text-avara-navy">{l.camera.cameraCode}</td>
                  <td className="px-5 py-3 font-mono text-[11px] text-gray-700">
                    {l.action} ({l.reasonCode})
                  </td>
                  <td className="px-5 py-3">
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
