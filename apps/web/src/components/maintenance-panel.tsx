'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ClipboardList,
  Clock,
  FileUp,
  History,
  Plus,
  RefreshCw,
  Wrench,
} from 'lucide-react';
import { useState } from 'react';
import { apiRequest, formatJakartaDateTime } from '@/lib/api';
import type { CurrentStaffUser } from './app-shell';
import { AvaraDialog } from './avara-dialog';
import { StatusBadge, type BadgeTone } from './status-badge';
import { useToast } from './toast-provider';

interface TicketRow {
  id: string;
  ticketNumber: string;
  category: string;
  description: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: string;
  createdAt: string;
  unit: { id: string; unitCode: string } | null;
  device: { id: string; deviceCode: string; name: string } | null;
  reporter: { id: string; fullName: string };
  workOrder: {
    id: string;
    assignedTechnicianId: string;
    technician: { id: string; fullName: string; email: string };
  } | null;
  _count: { attachments: number; updates: number };
}

interface TicketDetail extends TicketRow {
  resolutionSummary: string | null;
  closedAt: string | null;
  closedBy: { id: string; fullName: string } | null;
  updates: Array<{
    id: string;
    previousStatus: string | null;
    nextStatus: string;
    note: string;
    createdAt: string;
    actor: { fullName: string };
  }>;
  attachments: Array<{
    id: string;
    fileName: string;
    mimeType: string;
    stage: string;
    sizeBytes: number;
    createdAt: string;
    uploadedBy: { fullName: string };
  }>;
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

function ticketTone(status: string): BadgeTone {
  if (status === 'CLOSED' || status === 'RESOLVED') return 'success';
  if (status === 'IN_PROGRESS' || status === 'ASSIGNED') return 'info';
  if (status === 'WAITING_PART' || status === 'UNDER_REVIEW') return 'warning';
  if (status === 'REJECTED' || status === 'CANCELLED') return 'danger';
  return 'neutral';
}

function priorityTone(p: string): BadgeTone {
  if (p === 'CRITICAL') return 'danger';
  if (p === 'HIGH') return 'warning';
  if (p === 'MEDIUM') return 'info';
  return 'neutral';
}

export function MaintenancePanel({ user }: { user: CurrentStaffUser }) {
  const qc = useQueryClient();
  const { notify } = useToast();
  const canManage = user.permissions.includes('maintenance:manage');

  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [historyDeviceId, setHistoryDeviceId] = useState<string | null>(null);

  // Create Ticket modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [newUnitId, setNewUnitId] = useState('');
  const [newDeviceId, setNewDeviceId] = useState('');
  const [newCategory, setNewCategory] = useState('HVAC / AC');
  const [newPriority, setNewPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'>('MEDIUM');
  const [newDesc, setNewDesc] = useState('');

  // Assign & Update state
  const [assignTechId, setAssignTechId] = useState('');
  const [assignNote, setAssignNote] = useState('');
  const [updateStatus, setUpdateStatus] = useState('IN_PROGRESS');
  const [updateNote, setUpdateNote] = useState('');
  const [resolutionSummary, setResolutionSummary] = useState('');
  const [busy, setBusy] = useState(false);

  const ticketsQuery = useQuery({
    queryKey: ['maintenance-tickets', statusFilter],
    queryFn: () =>
      apiRequest<TicketRow[]>(
        `/maintenance/tickets${statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : ''}`,
      ),
  });

  const detailQuery = useQuery({
    queryKey: ['maintenance-detail', selectedId],
    queryFn: () => apiRequest<TicketDetail>(`/maintenance/tickets/${selectedId}`),
    enabled: Boolean(selectedId),
  });

  const techsQuery = useQuery({
    queryKey: ['maintenance-technicians'],
    queryFn: () =>
      apiRequest<Array<{ id: string; fullName: string; email: string }>>('/maintenance/technicians'),
    enabled: canManage,
  });

  const unitsQuery = useQuery({
    queryKey: ['units-list-mini'],
    queryFn: () => apiRequest<Array<{ id: string; unitCode: string }>>('/units'),
    enabled: createOpen,
  });

  const devicesQuery = useQuery({
    queryKey: ['devices-list-mini'],
    queryFn: () =>
      apiRequest<{ devices: Array<{ id: string; deviceCode: string; name: string }> }>('/devices'),
    enabled: createOpen,
  });

  const historyQuery = useQuery({
    queryKey: ['device-maint-history', historyDeviceId],
    queryFn: () => apiRequest<AssetHistoryResponse>(`/devices/${historyDeviceId}/maintenance-history`),
    enabled: Boolean(historyDeviceId),
  });

  async function handleCreateTicket(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/maintenance/tickets', {
        method: 'POST',
        body: JSON.stringify({
          ...(newUnitId ? { unitId: newUnitId } : {}),
          ...(newDeviceId ? { deviceId: newDeviceId } : {}),
          category: newCategory,
          priority: newPriority,
          description: newDesc,
        }),
      });
      setCreateOpen(false);
      setNewDesc('');
      notify('Tiket maintenance berhasil dibuat.', 'success');
      await qc.invalidateQueries({ queryKey: ['maintenance-tickets'] });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal membuat tiket.', 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function handleAssign() {
    if (!selectedId || !assignTechId) return;
    setBusy(true);
    try {
      await apiRequest(`/maintenance/tickets/${selectedId}/assign`, {
        method: 'POST',
        body: JSON.stringify({ technicianUserId: assignTechId, notes: assignNote || undefined }),
      });
      setAssignNote('');
      notify('Work order berhasil ditugaskan ke teknisi.', 'success');
      await qc.invalidateQueries({ queryKey: ['maintenance-tickets'] });
      await qc.invalidateQueries({ queryKey: ['maintenance-detail', selectedId] });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menugaskan teknisi.', 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateTicket() {
    if (!selectedId || updateNote.trim().length < 3) return;
    setBusy(true);
    try {
      await apiRequest(`/maintenance/tickets/${selectedId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: updateStatus,
          note: updateNote,
          resolutionSummary: resolutionSummary || undefined,
        }),
      });
      setUpdateNote('');
      setResolutionSummary('');
      notify(`Status tiket diperbarui ke ${updateStatus}.`, 'success');
      await qc.invalidateQueries({ queryKey: ['maintenance-tickets'] });
      await qc.invalidateQueries({ queryKey: ['maintenance-detail', selectedId] });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memperbarui tiket.', 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function handleFileUpload(
    e: React.ChangeEvent<HTMLInputElement>,
    stage: 'BEFORE_WORK' | 'AFTER_WORK',
  ) {
    const file = e.target.files?.[0];
    if (!file || !selectedId) return;
    setBusy(true);
    try {
      const reader = new FileReader();
      const base64 = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      await apiRequest(`/maintenance/tickets/${selectedId}/attachments`, {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || 'image/png',
          contentBase64: base64,
          stage,
        }),
      });
      notify(`Lampiran ${stage} berhasil diunggah ke private MinIO.`, 'success');
      await qc.invalidateQueries({ queryKey: ['maintenance-detail', selectedId] });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengunggah lampiran.', 'danger');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  async function handleOpenAttachment(attachmentId: string) {
    if (!selectedId) return;
    try {
      const res = await apiRequest<{ url: string }>(
        `/maintenance/tickets/${selectedId}/attachments/${attachmentId}/url`,
      );
      window.open(res.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal membuat signed URL.', 'danger');
    }
  }

  const allTickets = ticketsQuery.data ?? [];
  const tickets = priorityFilter
    ? allTickets.filter((t) => t.priority === priorityFilter)
    : allTickets;

  const submittedCount = allTickets.filter((t) => t.status === 'SUBMITTED' || t.status === 'UNDER_REVIEW').length;
  const activeCount = allTickets.filter((t) => t.status === 'ASSIGNED' || t.status === 'IN_PROGRESS' || t.status === 'WAITING_PART').length;
  const resolvedCount = allTickets.filter((t) => t.status === 'RESOLVED' || t.status === 'CLOSED').length;

  return (
    <div className="space-y-6">
      {/* Workflow Progress Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="avara-surface flex items-center justify-between p-5">
          <div>
            <div className="text-xs font-semibold text-avara-muted">Tiket Baru / Review</div>
            <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-avara-navy">
              {submittedCount}
            </div>
          </div>
          <StatusBadge label="SUBMITTED" tone="warning" />
        </div>
        <div className="avara-surface flex items-center justify-between p-5">
          <div>
            <div className="text-xs font-semibold text-avara-muted">Sedang Ditangani Teknisi</div>
            <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-avara-navy">
              {activeCount}
            </div>
          </div>
          <StatusBadge label="IN PROGRESS" tone="info" />
        </div>
        <div className="avara-surface flex items-center justify-between p-5">
          <div>
            <div className="text-xs font-semibold text-avara-muted">Selesai &amp; Ditutup</div>
            <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-avara-navy">
              {resolvedCount}
            </div>
          </div>
          <StatusBadge label="RESOLVED" tone="success" />
        </div>
      </div>

      {/* Main Tickets Table */}
      <section className="avara-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-avara-border px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-avara-gold-bg text-avara-gold">
              <ClipboardList className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-avara-navy">Maintenance Tickets &amp; Work Orders</h2>
              <p className="text-xs text-avara-muted">
                Isolasi teknisi aktif · Lampiran bukti tersimpan terenkripsi pada bucket MinIO privat.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter status tiket"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="avara-input h-9 px-3 text-xs font-medium"
            >
              <option value="">Semua Status</option>
              <option value="SUBMITTED">SUBMITTED</option>
              <option value="ASSIGNED">ASSIGNED</option>
              <option value="IN_PROGRESS">IN_PROGRESS</option>
              <option value="WAITING_PART">WAITING_PART</option>
              <option value="RESOLVED">RESOLVED</option>
              <option value="CLOSED">CLOSED</option>
            </select>

            <select
              aria-label="Filter prioritas tiket"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="avara-input h-9 px-3 text-xs font-medium"
            >
              <option value="">Semua Prioritas</option>
              <option value="CRITICAL">CRITICAL</option>
              <option value="HIGH">HIGH</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="LOW">LOW</option>
            </select>

            <button
              type="button"
              onClick={() => void ticketsQuery.refetch()}
              className="inline-flex h-9 items-center gap-1.5 rounded-inner border border-avara-border bg-white px-3 text-xs font-semibold text-avara-navy hover:bg-avara-subtle"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Segarkan
            </button>

            {(canManage || user.permissions.includes('maintenance:create:scoped')) && (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-inner bg-avara-navy px-4 text-xs font-semibold text-white transition hover:bg-avara-navy-hover"
              >
                <Plus className="h-3.5 w-3.5" />
                Buat Tiket
              </button>
            )}
          </div>
        </div>

        <div tabIndex={0} role="region" aria-label="Tabel tiket maintenance" className="avara-table-region">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-avara-border bg-avara-subtle/80 text-[11px] uppercase tracking-wider text-avara-muted">
              <tr>
                <th className="px-6 py-3 font-semibold">No. Tiket &amp; Waktu</th>
                <th className="px-6 py-3 font-semibold">Lokasi / Aset</th>
                <th className="px-6 py-3 font-semibold">Kategori</th>
                <th className="px-6 py-3 font-semibold">Prioritas</th>
                <th className="px-6 py-3 font-semibold">Teknisi</th>
                <th className="px-6 py-3 font-semibold">Status</th>
                <th className="px-6 py-3 font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-avara-border/70 text-xs">
              {tickets.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-10 text-center text-sm text-avara-muted">
                    Belum ada tiket maintenance pada scope Anda.
                  </td>
                </tr>
              ) : (
                tickets.map((t) => (
                  <tr key={t.id} className="transition hover:bg-avara-canvas/70">
                    <td className="px-6 py-3.5">
                      <div className="font-mono font-bold tabular-nums text-avara-navy">
                        {t.ticketNumber}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 font-mono text-[10px] text-avara-muted">
                        <Clock className="h-3 w-3" />
                        {formatJakartaDateTime(t.createdAt)}
                      </div>
                    </td>
                    <td className="px-6 py-3.5 text-avara-ink">
                      <div className="font-semibold">
                        {t.unit ? `Unit ${t.unit.unitCode}` : 'Area Umum'}
                      </div>
                      {t.device && (
                        <button
                          type="button"
                          onClick={() => setHistoryDeviceId(t.device!.id)}
                          className="mt-0.5 inline-flex items-center gap-1 font-mono text-[11px] font-medium text-avara-gold underline hover:text-avara-navy"
                        >
                          <History className="h-3 w-3" />
                          {t.device.deviceCode}
                        </button>
                      )}
                    </td>
                    <td className="px-6 py-3.5">
                      <div className="font-semibold text-avara-ink">{t.category}</div>
                      <div className="max-w-xs truncate text-[11px] text-avara-muted">{t.description}</div>
                    </td>
                    <td className="px-6 py-3.5">
                      <StatusBadge label={t.priority} tone={priorityTone(t.priority)} />
                    </td>
                    <td className="px-6 py-3.5 text-avara-ink">
                      {t.workOrder?.technician.fullName ?? (
                        <span className="text-avara-muted">Belum ditugaskan</span>
                      )}
                    </td>
                    <td className="px-6 py-3.5">
                      <StatusBadge label={t.status} tone={ticketTone(t.status)} />
                    </td>
                    <td className="px-6 py-3.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(t.id);
                          setUpdateStatus(t.status === 'ASSIGNED' ? 'IN_PROGRESS' : 'RESOLVED');
                        }}
                        className="rounded-lg border border-avara-border bg-white px-3 py-1.5 text-xs font-semibold text-avara-navy transition hover:bg-avara-subtle"
                      >
                        Timeline &amp; Aksi
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Asset Maintenance History Modal */}
      <AvaraDialog
        open={Boolean(historyDeviceId && historyQuery.data)}
        onClose={() => setHistoryDeviceId(null)}
        title={
          historyQuery.data
            ? `Asset Maintenance History — ${historyQuery.data.device.deviceCode}`
            : 'Asset Maintenance History'
        }
        subtitle={historyQuery.data?.device.name}
        maxWidthClass="max-w-lg"
      >
        {historyQuery.data && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <StatusBadge label={`Total Perbaikan: ${historyQuery.data.totalRepairsCount}`} tone="info" />
              {Object.entries(historyQuery.data.failureBreakdown).map(([k, v]) => (
                <StatusBadge key={k} label={`${k}: ${v}x`} tone="warning" />
              ))}
            </div>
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
          </div>
        )}
      </AvaraDialog>

      {/* Create Ticket Modal */}
      <AvaraDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Buat Tiket Maintenance"
        subtitle="Tiket akan otomatis tercatat dan dapat langsung ditugaskan ke teknisi."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCreateTicket} className="space-y-4 text-xs">
          <div>
            <label className="mb-1.5 block font-semibold text-avara-navy">Unit (Opsional)</label>
            <select
              value={newUnitId}
              onChange={(e) => setNewUnitId(e.target.value)}
              className="avara-input h-10 w-full px-3"
            >
              <option value="">Area Umum / Tanpa Unit</option>
              {(unitsQuery.data ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  Unit {u.unitCode}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block font-semibold text-avara-navy">Perangkat / Aset (Opsional)</label>
            <select
              value={newDeviceId}
              onChange={(e) => setNewDeviceId(e.target.value)}
              className="avara-input h-10 w-full px-3"
            >
              <option value="">Tidak terkait perangkat spesifik</option>
              {(devicesQuery.data?.devices ?? []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.deviceCode} — {d.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block font-semibold text-avara-navy">Kategori</label>
              <input
                required
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="avara-input h-10 w-full px-3"
              />
            </div>
            <div>
              <label className="mb-1.5 block font-semibold text-avara-navy">Prioritas</label>
              <select
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value as 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL')}
                className="avara-input h-10 w-full px-3"
              >
                <option value="LOW">LOW</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="HIGH">HIGH</option>
                <option value="CRITICAL">CRITICAL</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1.5 block font-semibold text-avara-navy">Deskripsi Keluhan</label>
            <textarea
              required
              minLength={10}
              rows={3}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Jelaskan detail kendala minimal 10 karakter..."
              className="avara-input w-full p-3"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="h-10 rounded-inner border border-avara-border px-4 font-semibold text-avara-ink"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={busy}
              className="h-10 rounded-inner bg-avara-navy px-5 font-semibold text-white disabled:opacity-50"
            >
              Simpan Tiket
            </button>
          </div>
        </form>
      </AvaraDialog>

      {/* Ticket Detail & Timeline Drawer */}
      <AvaraDialog
        open={Boolean(selectedId && detailQuery.data)}
        onClose={() => setSelectedId(null)}
        variant="drawer"
        maxWidthClass="max-w-lg"
        title={detailQuery.data ? `${detailQuery.data.ticketNumber} — ${detailQuery.data.category}` : 'Detail Tiket'}
        subtitle={
          detailQuery.data
            ? `Dilaporkan oleh ${detailQuery.data.reporter.fullName} · ${formatJakartaDateTime(detailQuery.data.createdAt)}`
            : undefined
        }
      >
        {detailQuery.data && (
          <div className="space-y-5 text-xs">
            <div className="flex flex-wrap gap-2">
              <StatusBadge label={detailQuery.data.status} tone={ticketTone(detailQuery.data.status)} />
              <StatusBadge label={detailQuery.data.priority} tone={priorityTone(detailQuery.data.priority)} />
              {detailQuery.data.unit && <StatusBadge label={`Unit ${detailQuery.data.unit.unitCode}`} tone="gold" />}
            </div>

            <p className="rounded-inner border border-avara-border bg-avara-canvas p-4 text-sm leading-relaxed text-avara-ink">
              {detailQuery.data.description}
            </p>

            {/* Assign Technician */}
            {canManage && (
              <div className="space-y-2.5 rounded-inner border border-avara-border bg-white p-4">
                <div className="flex items-center gap-2 font-bold text-avara-navy">
                  <Wrench className="h-3.5 w-3.5 text-avara-gold" />
                  Penugasan Teknisi (Work Order)
                </div>
                <select
                  value={assignTechId}
                  onChange={(e) => setAssignTechId(e.target.value)}
                  className="avara-input h-10 w-full px-3"
                >
                  <option value="">Pilih teknisi...</option>
                  {(techsQuery.data ?? []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.fullName} ({t.email})
                    </option>
                  ))}
                </select>
                <input
                  placeholder="Catatan penugasan (opsional)"
                  value={assignNote}
                  onChange={(e) => setAssignNote(e.target.value)}
                  className="avara-input h-10 w-full px-3"
                />
                <button
                  type="button"
                  disabled={busy || !assignTechId}
                  onClick={() => void handleAssign()}
                  className="h-9 rounded-inner bg-avara-navy px-4 font-semibold text-white disabled:opacity-50"
                >
                  Tugaskan Teknisi
                </button>
              </div>
            )}

            {/* Status Update */}
            <div className="space-y-2.5 rounded-inner border border-avara-border bg-white p-4">
              <div className="font-bold text-avara-navy">Perbarui Progres / Penutupan</div>
              <select
                value={updateStatus}
                onChange={(e) => setUpdateStatus(e.target.value)}
                className="avara-input h-10 w-full px-3"
              >
                <option value="UNDER_REVIEW">UNDER_REVIEW</option>
                <option value="IN_PROGRESS">IN_PROGRESS</option>
                <option value="WAITING_PART">WAITING_PART</option>
                <option value="RESOLVED">RESOLVED</option>
                <option value="CLOSED">CLOSED</option>
              </select>
              <textarea
                rows={2}
                placeholder="Catatan pengerjaan (minimal 3 karakter)"
                value={updateNote}
                onChange={(e) => setUpdateNote(e.target.value)}
                className="avara-input w-full p-3"
              />
              {(updateStatus === 'RESOLVED' || updateStatus === 'CLOSED') && (
                <input
                  placeholder="Ringkasan penyelesaian (masuk Asset Maintenance History)"
                  value={resolutionSummary}
                  onChange={(e) => setResolutionSummary(e.target.value)}
                  className="avara-input h-10 w-full px-3"
                />
              )}
              <button
                type="button"
                disabled={busy || updateNote.trim().length < 3}
                onClick={() => void handleUpdateTicket()}
                className="h-9 rounded-inner bg-avara-sage px-4 font-semibold text-white disabled:opacity-50"
              >
                Simpan Pembaruan
              </button>
            </div>

            {/* Private MinIO Evidence */}
            <div className="space-y-2.5 rounded-inner border border-avara-border bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-avara-navy">Lampiran Bukti (Private MinIO)</span>
                <div className="flex gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-avara-border bg-avara-canvas px-2.5 py-1.5 font-semibold text-avara-navy hover:bg-avara-subtle">
                    <FileUp className="h-3.5 w-3.5 text-avara-gold" />
                    Before
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={(e) => void handleFileUpload(e, 'BEFORE_WORK')}
                    />
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-avara-border bg-avara-canvas px-2.5 py-1.5 font-semibold text-avara-navy hover:bg-avara-subtle">
                    <FileUp className="h-3.5 w-3.5 text-avara-sage" />
                    After
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={(e) => void handleFileUpload(e, 'AFTER_WORK')}
                    />
                  </label>
                </div>
              </div>
              {detailQuery.data.attachments.length === 0 ? (
                <div className="text-avara-muted">Belum ada lampiran bukti kerja.</div>
              ) : (
                <div className="space-y-1.5">
                  {detailQuery.data.attachments.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center justify-between rounded-lg border border-avara-border bg-avara-canvas px-3 py-2"
                    >
                      <div>
                        <div className="font-semibold text-avara-ink">{a.fileName}</div>
                        <div className="text-[11px] text-avara-muted">
                          {a.stage} · {Math.ceil(a.sizeBytes / 1024)} KB
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleOpenAttachment(a.id)}
                        className="font-semibold text-avara-gold underline hover:text-avara-navy"
                      >
                        Signed URL
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Visual Activity Timeline */}
            <div>
              <div className="mb-3 font-bold uppercase tracking-wider text-avara-muted">
                Timeline Aktivitas Tiket
              </div>
              <ol className="relative ml-2 space-y-4 border-l-2 border-avara-gold-border pl-5">
                {detailQuery.data.updates.map((u) => (
                  <li key={u.id} className="relative">
                    <span className="absolute -left-[25px] top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-avara-gold" />
                    <div className="rounded-inner border border-avara-border bg-avara-canvas p-3">
                      <div className="flex items-center justify-between gap-2">
                        <StatusBadge label={u.nextStatus} tone={ticketTone(u.nextStatus)} />
                        <span className="font-mono text-[10px] text-avara-muted">
                          {formatJakartaDateTime(u.createdAt)}
                        </span>
                      </div>
                      <p className="mt-2 text-xs text-avara-ink">{u.note}</p>
                      <div className="mt-1 text-[11px] text-avara-muted">Oleh: {u.actor.fullName}</div>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
      </AvaraDialog>
    </div>
  );
}
