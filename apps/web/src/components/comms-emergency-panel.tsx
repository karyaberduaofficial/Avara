'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Bell, Megaphone, RefreshCw, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { apiRequest, formatJakartaDateTime } from '@/lib/api';
import type { CurrentStaffUser } from './app-shell';
import { StatusBadge, type BadgeTone } from './status-badge';

interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  priority: 'NORMAL' | 'IMPORTANT' | 'EMERGENCY';
  targetScope: string;
  publishedAt: string;
  author: { fullName: string };
}

interface IncidentItem {
  id: string;
  category: string;
  severity: string;
  locationLabel: string;
  description: string;
  status: string;
  resolutionNote: string | null;
  createdAt: string;
  reporter: { fullName: string; phone: string | null };
  assignedSecurity: { fullName: string } | null;
}

interface NotificationItem {
  id: string;
  category: string;
  title: string;
  body: string;
  lockScreenSummary: string;
  isCritical: boolean;
  readAt: string | null;
  createdAt: string;
}

function incTone(status: string): BadgeTone {
  if (status === 'RESOLVED' || status === 'CLOSED') return 'success';
  if (status === 'DISPATCHED' || status === 'ACKNOWLEDGED') return 'info';
  return 'danger';
}

export function CommsEmergencyPanel({ user }: { user: CurrentStaffUser }) {
  const qc = useQueryClient();
  const canPublish = user.permissions.includes('announcements:publish');
  const canManageIncidents = user.permissions.includes('incidents:manage');

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [priority, setPriority] = useState<'NORMAL' | 'IMPORTANT' | 'EMERGENCY'>('NORMAL');
  const [targetScope, setTargetScope] = useState<'ALL' | 'RESIDENTS' | 'STAFF'>('ALL');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const annQuery = useQuery({
    queryKey: ['announcements-list'],
    queryFn: () => apiRequest<AnnouncementItem[]>('/announcements'),
  });

  const incQuery = useQuery({
    queryKey: ['incidents-list'],
    queryFn: () => apiRequest<IncidentItem[]>('/incidents'),
  });

  const notifQuery = useQuery({
    queryKey: ['notifications-inbox'],
    queryFn: () => apiRequest<{ items: NotificationItem[]; unreadCount: number }>('/notifications'),
  });

  async function handlePublishAnnouncement(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ deliveredCount: number }>('/announcements', {
        method: 'POST',
        body: JSON.stringify({ title, body, priority, targetScope, targetUnitIds: [] }),
      });
      setTitle('');
      setBody('');
      setFeedback({
        type: 'ok',
        text: `Pengumuman (${priority}) diterbitkan & dikirim ke ${res.deliveredCount} penerima aktif.`,
      });
      await qc.invalidateQueries({ queryKey: ['announcements-list'] });
      await qc.invalidateQueries({ queryKey: ['notifications-inbox'] });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menerbitkan pengumuman.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateIncident(id: string, status: 'ACKNOWLEDGED' | 'DISPATCHED' | 'RESOLVED' | 'CLOSED') {
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest(`/incidents/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, resolutionNote: `Status diperbarui oleh ${user.fullName} menjadi ${status}.` }),
      });
      setFeedback({ type: 'ok', text: `Insiden diperbarui ke ${status}.` });
      await qc.invalidateQueries({ queryKey: ['incidents-list'] });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memperbarui insiden.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleMarkAllRead() {
    await apiRequest('/notifications/read-all', { method: 'POST', body: '{}' });
    await qc.invalidateQueries({ queryKey: ['notifications-inbox'] });
  }

  return (
    <div className="space-y-6">
      {/* FR-EMG-005 Explicit Life-Safety Disclaimer */}
      <div className="flex items-start gap-3 rounded-xl border border-[#FECDCA] bg-[#FEF3F2] p-4 text-xs text-[#B42318]">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <div className="font-semibold">Peringatan Keselamatan Jiwa (FR-EMG-005)</div>
          <p className="mt-0.5">
            Platform AVARA Management &amp; AVARA Living <strong>bukan pengganti</strong> sistem fire alarm, fire suppression, maupun jalur evakuasi darurat bangunan. Kontak Pos Keamanan: <strong>Ext. 911 — Pos Keamanan Lobby Utama</strong>.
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

      {/* Emergency Incidents Board */}
      <section className="rounded-xl border border-avara-border bg-white">
        <div className="flex items-center justify-between border-b border-avara-border px-5 py-4">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-[#B42318]" />
            <div>
              <h2 className="text-sm font-semibold text-avara-navy">Laporan Insiden &amp; Bantuan Keamanan</h2>
              <p className="text-xs text-gray-500">Security menerima, menugaskan petugas lapangan, dan menyelesaikan insiden penghuni.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void incQuery.refetch()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-avara-border px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-avara-subtle"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Segarkan
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-avara-border bg-avara-subtle text-xs uppercase text-gray-600">
              <tr>
                <th className="px-5 py-3 font-semibold">Waktu (WIB)</th>
                <th className="px-5 py-3 font-semibold">Kategori / Lokasi</th>
                <th className="px-5 py-3 font-semibold">Pelapor</th>
                <th className="px-5 py-3 font-semibold">Status</th>
                <th className="px-5 py-3 font-semibold">Tindakan Security</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-avara-border text-xs">
              {(incQuery.data ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-6 text-center text-gray-500">
                    Tidak ada laporan insiden aktif.
                  </td>
                </tr>
              ) : (
                (incQuery.data ?? []).map((inc) => (
                  <tr key={inc.id} className="hover:bg-avara-canvas">
                    <td className="px-5 py-3 font-mono text-gray-600">{formatJakartaDateTime(inc.createdAt)}</td>
                    <td className="px-5 py-3">
                      <div className="font-semibold text-avara-navy">{inc.category} ({inc.severity})</div>
                      <div className="text-gray-600">{inc.locationLabel}</div>
                      <div className="mt-0.5 text-[11px] text-gray-500">{inc.description}</div>
                    </td>
                    <td className="px-5 py-3 text-gray-700">{inc.reporter.fullName}</td>
                    <td className="px-5 py-3">
                      <StatusBadge label={inc.status} tone={incTone(inc.status)} />
                    </td>
                    <td className="px-5 py-3">
                      {canManageIncidents && inc.status !== 'CLOSED' && (
                        <div className="flex flex-wrap gap-1.5">
                          {inc.status === 'REPORTED' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleUpdateIncident(inc.id, 'ACKNOWLEDGED')}
                              className="rounded border border-avara-navy px-2 py-1 font-medium text-avara-navy"
                            >
                              Acknowledge
                            </button>
                          )}
                          {(inc.status === 'REPORTED' || inc.status === 'ACKNOWLEDGED') && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleUpdateIncident(inc.id, 'DISPATCHED')}
                              className="rounded bg-[#B42318] px-2 py-1 font-medium text-white"
                            >
                              Dispatch
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleUpdateIncident(inc.id, 'RESOLVED')}
                            className="rounded bg-[#067647] px-2 py-1 font-medium text-white"
                          >
                            Resolve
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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Publish Announcement + Feed */}
        <section className="space-y-4 rounded-xl border border-avara-border bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-avara-navy">
            <Megaphone className="h-4 w-4" />
            Pengumuman Gedung &amp; Broadcast Darurat
          </div>
          {canPublish && (
            <form onSubmit={handlePublishAnnouncement} className="space-y-2.5 border-b border-avara-border pb-4 text-xs">
              <input
                required
                minLength={3}
                placeholder="Judul pengumuman..."
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg border border-avara-border px-3 py-2"
              />
              <textarea
                required
                minLength={10}
                rows={3}
                placeholder="Isi pengumuman untuk penghuni/staf..."
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="w-full rounded-lg border border-avara-border px-3 py-2"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as 'NORMAL' | 'IMPORTANT' | 'EMERGENCY')}
                  className="rounded-lg border border-avara-border px-2.5 py-2"
                >
                  <option value="NORMAL">NORMAL</option>
                  <option value="IMPORTANT">IMPORTANT</option>
                  <option value="EMERGENCY">EMERGENCY (Bypass Mute)</option>
                </select>
                <select
                  value={targetScope}
                  onChange={(e) => setTargetScope(e.target.value as 'ALL' | 'RESIDENTS' | 'STAFF')}
                  className="rounded-lg border border-avara-border px-2.5 py-2"
                >
                  <option value="ALL">Semua Pengguna</option>
                  <option value="RESIDENTS">Penghuni Saja</option>
                  <option value="STAFF">Staf Gedung Saja</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-avara-navy px-4 py-2 font-medium text-white disabled:opacity-50"
              >
                Terbitkan Pengumuman
              </button>
            </form>
          )}
          <div className="space-y-2.5 text-xs">
            {(annQuery.data ?? []).map((a) => (
              <div key={a.id} className="rounded-lg border border-avara-border bg-avara-canvas p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-avara-navy">{a.title}</span>
                  <StatusBadge
                    label={a.priority}
                    tone={a.priority === 'EMERGENCY' ? 'danger' : a.priority === 'IMPORTANT' ? 'warning' : 'neutral'}
                  />
                </div>
                <p className="mt-1 text-gray-700">{a.body}</p>
                <div className="mt-1.5 text-[11px] text-gray-500">
                  Target: {a.targetScope} · Oleh {a.author.fullName} · {formatJakartaDateTime(a.publishedAt)}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Notification Center */}
        <section className="space-y-3 rounded-xl border border-avara-border bg-white p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-avara-navy">
              <Bell className="h-4 w-4" />
              Notification Center ({notifQuery.data?.unreadCount ?? 0} belum dibaca)
            </div>
            {(notifQuery.data?.unreadCount ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => void handleMarkAllRead()}
                className="text-xs font-medium text-[#0B6B74] underline"
              >
                Tandai semua dibaca
              </button>
            )}
          </div>
          <div className="space-y-2 text-xs">
            {(notifQuery.data?.items ?? []).length === 0 ? (
              <div className="py-6 text-center text-gray-500">Belum ada notifikasi masuk.</div>
            ) : (
              (notifQuery.data?.items ?? []).map((n) => (
                <div
                  key={n.id}
                  className={`rounded-lg border p-3 ${
                    n.readAt ? 'border-avara-border bg-white' : 'border-[#B2DDFF] bg-[#EFF8FF]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-avara-navy">{n.title}</span>
                    <StatusBadge label={n.category} tone={n.isCritical ? 'danger' : 'info'} />
                  </div>
                  <p className="mt-1 text-gray-700">{n.body}</p>
                  <div className="mt-1 text-[11px] text-gray-500">
                    Lock-screen preview (zero-PII): &ldquo;{n.lockScreenSummary}&rdquo;
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
