'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Bell, Megaphone, RefreshCw, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { apiRequest, formatJakartaDateTime } from '@/lib/api';
import type { CurrentStaffUser } from './app-shell';
import { StatusBadge, type BadgeTone } from './status-badge';
import { useToast } from './toast-provider';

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
  const { notify } = useToast();
  const canPublish = user.permissions.includes('announcements:publish');
  const canManageIncidents = user.permissions.includes('incidents:manage');

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [priority, setPriority] = useState<'NORMAL' | 'IMPORTANT' | 'EMERGENCY'>('NORMAL');
  const [targetScope, setTargetScope] = useState<'ALL' | 'RESIDENTS' | 'STAFF'>('ALL');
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
    try {
      const res = await apiRequest<{ deliveredCount: number }>('/announcements', {
        method: 'POST',
        body: JSON.stringify({ title, body, priority, targetScope, targetUnitIds: [] }),
      });
      setTitle('');
      setBody('');
      notify(`Pengumuman (${priority}) diterbitkan ke ${res.deliveredCount} penerima aktif.`, 'success');
      await qc.invalidateQueries({ queryKey: ['announcements-list'] });
      await qc.invalidateQueries({ queryKey: ['notifications-inbox'] });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menerbitkan pengumuman.', 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateIncident(
    id: string,
    status: 'ACKNOWLEDGED' | 'DISPATCHED' | 'RESOLVED' | 'CLOSED',
  ) {
    setBusy(true);
    try {
      await apiRequest(`/incidents/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          resolutionNote: `Status diperbarui oleh ${user.fullName} menjadi ${status}.`,
        }),
      });
      notify(`Status insiden diperbarui ke ${status}.`, 'success');
      await qc.invalidateQueries({ queryKey: ['incidents-list'] });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memperbarui insiden.', 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function handleMarkAllRead() {
    await apiRequest('/notifications/read-all', { method: 'POST', body: '{}' });
    notify('Seluruh notifikasi ditandai telah dibaca.', 'info');
    await qc.invalidateQueries({ queryKey: ['notifications-inbox'] });
  }

  return (
    <div className="space-y-6">
      {/* Explicit Life-Safety Disclaimer Banner (FR-EMG-005) */}
      <div className="flex items-start gap-3.5 rounded-card border border-[#FBCAC5] bg-[#FEF3F2] p-5 text-xs text-avara-coral shadow-card">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-avara-coral text-white">
          <AlertTriangle className="h-4.5 w-4.5" />
        </div>
        <div>
          <div className="text-sm font-bold text-avara-coral">
            Peringatan Keselamatan Jiwa (Life-Safety Disclaimer)
          </div>
          <p className="mt-1 leading-relaxed text-[#7F1D1D]">
            Platform AVARA Management &amp; AVARA Living <strong>bukan pengganti</strong> sistem fire
            alarm, fire suppression, maupun jalur evakuasi darurat bangunan. Kontak Pos Keamanan
            24 Jam: <strong>Ext. 911 — Pos Keamanan Lobby Utama</strong>.
          </p>
        </div>
      </div>

      {/* Emergency Incidents Dispatch Board */}
      <section className="avara-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-avara-border px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FEF3F2] text-avara-coral">
              <ShieldAlert className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-avara-navy">
                Laporan Insiden &amp; Respons Keamanan
              </h2>
              <p className="text-xs text-avara-muted">
                Security menerima laporan penghuni, melakukan dispatch petugas, dan menutup insiden ter-audit.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void incQuery.refetch()}
            className="inline-flex h-9 items-center gap-1.5 rounded-inner border border-avara-border bg-white px-3 text-xs font-semibold text-avara-navy hover:bg-avara-subtle"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Segarkan
          </button>
        </div>

        <div tabIndex={0} role="region" aria-label="Tabel laporan insiden" className="avara-table-region">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-avara-border bg-avara-subtle/80 text-[11px] uppercase tracking-wider text-avara-muted">
              <tr>
                <th className="px-6 py-3 font-semibold">Waktu (WIB)</th>
                <th className="px-6 py-3 font-semibold">Kategori / Lokasi</th>
                <th className="px-6 py-3 font-semibold">Pelapor</th>
                <th className="px-6 py-3 font-semibold">Status</th>
                <th className="px-6 py-3 font-semibold">Tindakan Security</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-avara-border/70 text-xs">
              {(incQuery.data ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-10 text-center text-sm text-avara-muted">
                    Tidak ada laporan insiden aktif saat ini.
                  </td>
                </tr>
              ) : (
                (incQuery.data ?? []).map((inc) => (
                  <tr key={inc.id} className="hover:bg-avara-canvas/70">
                    <td className="whitespace-nowrap px-6 py-3.5 font-mono text-avara-muted">
                      {formatJakartaDateTime(inc.createdAt)}
                    </td>
                    <td className="px-6 py-3.5">
                      <div className="font-bold text-avara-navy">
                        {inc.category} · <span className="text-avara-coral">{inc.severity}</span>
                      </div>
                      <div className="text-avara-ink">{inc.locationLabel}</div>
                      <div className="mt-0.5 text-[11px] text-avara-muted">{inc.description}</div>
                    </td>
                    <td className="px-6 py-3.5 font-medium text-avara-ink">{inc.reporter.fullName}</td>
                    <td className="px-6 py-3.5">
                      <StatusBadge label={inc.status} tone={incTone(inc.status)} />
                    </td>
                    <td className="px-6 py-3.5">
                      {canManageIncidents && inc.status !== 'CLOSED' ? (
                        <div className="flex flex-wrap gap-1.5">
                          {inc.status === 'REPORTED' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleUpdateIncident(inc.id, 'ACKNOWLEDGED')}
                              className="rounded-lg border border-avara-navy px-2.5 py-1 font-semibold text-avara-navy hover:bg-avara-canvas"
                            >
                              Acknowledge
                            </button>
                          )}
                          {(inc.status === 'REPORTED' || inc.status === 'ACKNOWLEDGED') && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleUpdateIncident(inc.id, 'DISPATCHED')}
                              className="rounded-lg bg-avara-coral px-2.5 py-1 font-semibold text-white"
                            >
                              Dispatch
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleUpdateIncident(inc.id, 'RESOLVED')}
                            className="rounded-lg bg-avara-sage px-2.5 py-1 font-semibold text-white"
                          >
                            Resolve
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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Announcements Composer & Feed */}
        <section className="avara-surface space-y-5 p-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-avara-navy text-avara-gold-accent">
              <Megaphone className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-avara-navy">Pengumuman Gedung &amp; Broadcast</h2>
              <p className="text-xs text-avara-muted">
                Siaran informasi operasional kepada penghuni, staf, atau seluruh ekosistem.
              </p>
            </div>
          </div>

          {canPublish && (
            <form
              onSubmit={handlePublishAnnouncement}
              className="space-y-3 border-b border-avara-border pb-5 text-xs"
            >
              <input
                required
                minLength={3}
                placeholder="Judul pengumuman..."
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="avara-input h-10 w-full px-3.5"
              />
              <textarea
                required
                minLength={10}
                rows={3}
                placeholder="Isi pengumuman resmi untuk penghuni/staf..."
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="avara-input w-full p-3"
              />
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as 'NORMAL' | 'IMPORTANT' | 'EMERGENCY')}
                  className="avara-input h-10 px-3"
                >
                  <option value="NORMAL">NORMAL</option>
                  <option value="IMPORTANT">IMPORTANT</option>
                  <option value="EMERGENCY">EMERGENCY (Bypass Mute)</option>
                </select>
                <select
                  value={targetScope}
                  onChange={(e) => setTargetScope(e.target.value as 'ALL' | 'RESIDENTS' | 'STAFF')}
                  className="avara-input h-10 px-3"
                >
                  <option value="ALL">Semua Pengguna</option>
                  <option value="RESIDENTS">Penghuni Saja</option>
                  <option value="STAFF">Staf Gedung Saja</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="h-10 w-full rounded-inner bg-avara-navy px-4 font-semibold text-white transition hover:bg-avara-navy-hover disabled:opacity-50"
              >
                Terbitkan Pengumuman
              </button>
            </form>
          )}

          <div className="space-y-3 text-xs">
            {(annQuery.data ?? []).map((a) => (
              <div
                key={a.id}
                className="rounded-inner border border-avara-border bg-avara-canvas p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-avara-navy">{a.title}</span>
                  <StatusBadge
                    label={a.priority}
                    tone={
                      a.priority === 'EMERGENCY'
                        ? 'danger'
                        : a.priority === 'IMPORTANT'
                          ? 'warning'
                          : 'neutral'
                    }
                  />
                </div>
                <p className="mt-1.5 leading-relaxed text-avara-ink">{a.body}</p>
                <div className="mt-2 text-[11px] text-avara-muted">
                  Target: {a.targetScope} · Oleh {a.author.fullName} ·{' '}
                  {formatJakartaDateTime(a.publishedAt)}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Zero-PII Notification Center */}
        <section className="avara-surface space-y-4 p-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-avara-gold-bg text-avara-gold">
                <Bell className="h-4.5 w-4.5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-avara-navy">
                  Notification Center ({notifQuery.data?.unreadCount ?? 0} belum dibaca)
                </h2>
                <p className="text-xs text-avara-muted">
                  Preview lock-screen disanitasi tanpa memaparkan data pribadi (Zero-PII).
                </p>
              </div>
            </div>
            {(notifQuery.data?.unreadCount ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => void handleMarkAllRead()}
                className="text-xs font-semibold text-avara-gold underline hover:text-avara-navy"
              >
                Tandai dibaca
              </button>
            )}
          </div>

          <div className="space-y-2.5 text-xs">
            {(notifQuery.data?.items ?? []).length === 0 ? (
              <div className="rounded-inner border border-avara-border bg-avara-canvas py-8 text-center text-avara-muted">
                Belum ada notifikasi masuk.
              </div>
            ) : (
              (notifQuery.data?.items ?? []).map((n) => (
                <div
                  key={n.id}
                  className={`rounded-inner border p-4 transition ${
                    n.readAt
                      ? 'border-avara-border bg-white'
                      : 'border-avara-gold-border bg-avara-gold-bg/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-avara-navy">{n.title}</span>
                    <StatusBadge label={n.category} tone={n.isCritical ? 'danger' : 'info'} />
                  </div>
                  <p className="mt-1 leading-relaxed text-avara-ink">{n.body}</p>
                  <div className="mt-2 rounded-md bg-avara-canvas px-2.5 py-1 font-mono text-[10px] text-avara-muted">
                    Lock-screen preview: &ldquo;{n.lockScreenSummary}&rdquo;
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
