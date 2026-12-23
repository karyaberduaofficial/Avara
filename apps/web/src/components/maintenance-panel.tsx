'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, FileUp, History, Plus, RefreshCw, Wrench, X } from 'lucide-react';
import { useState } from 'react';
import { apiRequest, formatJakartaDateTime } from '@/lib/api';
import type { CurrentStaffUser } from './app-shell';
import { StatusBadge, type BadgeTone } from './status-badge';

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
  const canManage = user.permissions.includes('maintenance:manage');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [historyDeviceId, setHistoryDeviceId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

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
    queryFn: () => apiRequest<Array<{ id: string; fullName: string; email: string }>>('/maintenance/technicians'),
    enabled: canManage,
  });

  const unitsQuery = useQuery({
    queryKey: ['units-list-mini'],
    queryFn: () => apiRequest<Array<{ id: string; unitCode: string }>>('/units'),
    enabled: createOpen,
  });

  const devicesQuery = useQuery({
    queryKey: ['devices-list-mini'],
    queryFn: () => apiRequest<{ devices: Array<{ id: string; deviceCode: string; name: string }> }>('/devices'),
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
    setFeedback(null);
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
      setFeedback({ type: 'ok', text: 'Tiket maintenance berhasil dibuat.' });
      await qc.invalidateQueries({ queryKey: ['maintenance-tickets'] });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membuat tiket.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleAssign() {
    if (!selectedId || !assignTechId) return;
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest(`/maintenance/tickets/${selectedId}/assign`, {
        method: 'POST',
        body: JSON.stringify({ technicianUserId: assignTechId, notes: assignNote || undefined }),
      });
      setAssignNote('');
      setFeedback({ type: 'ok', text: 'Work order berhasil ditugaskan ke teknisi.' });
      await qc.invalidateQueries({ queryKey: ['maintenance-tickets'] });
      await qc.invalidateQueries({ queryKey: ['maintenance-detail', selectedId] });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menugaskan teknisi.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateTicket() {
    if (!selectedId || updateNote.trim().length < 3) return;
    setBusy(true);
    setFeedback(null);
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
      setFeedback({ type: 'ok', text: `Status tiket diperbarui ke ${updateStatus}.` });
      await qc.invalidateQueries({ queryKey: ['maintenance-tickets'] });
      await qc.invalidateQueries({ queryKey: ['maintenance-detail', selectedId] });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memperbarui tiket.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>, stage: 'BEFORE_WORK' | 'AFTER_WORK') {
    const file = e.target.files?.[0];
    if (!file || !selectedId) return;
    setBusy(true);
    setFeedback(null);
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
      setFeedback({ type: 'ok', text: `Lampiran ${stage} berhasil diunggah ke private MinIO.` });
      await qc.invalidateQueries({ queryKey: ['maintenance-detail', selectedId] });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal mengunggah lampiran.' });
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  async function handleOpenAttachment(attachmentId: string) {
    if (!selectedId) return;
    try {
      const res = await apiRequest<{ url: string }>(`/maintenance/tickets/${selectedId}/attachments/${attachmentId}/url`);
      window.open(res.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membuat signed URL.' });
    }
  }

  const tickets = ticketsQuery.data ?? [];

  return (
    <div className="space-y-6">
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

      <section className="rounded-xl border border-avara-border bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-avara-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <ClipboardList className="h-5 w-5 text-avara-navy" />
            <div>
              <h2 className="text-sm font-semibold text-avara-navy">
                Maintenance Tickets &amp; Work Orders
              </h2>
              <p className="text-xs text-gray-500">
                Teknisi hanya melihat work order yang ditugaskan (FR-MNT-006). Lampiran disimpan pada bucket MinIO privat.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-avara-border bg-white px-3 py-1.5 text-xs text-gray-700"
            >
              <option value="">Semua Status</option>
              <option value="SUBMITTED">SUBMITTED</option>
              <option value="ASSIGNED">ASSIGNED</option>
              <option value="IN_PROGRESS">IN_PROGRESS</option>
              <option value="WAITING_PART">WAITING_PART</option>
              <option value="RESOLVED">RESOLVED</option>
              <option value="CLOSED">CLOSED</option>
            </select>

            <button
              type="button"
              onClick={() => void ticketsQuery.refetch()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-avara-border px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-avara-subtle"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Segarkan
            </button>

            {(canManage || user.permissions.includes('maintenance:create:scoped')) && (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-avara-navy px-3 py-1.5 text-xs font-medium text-white hover:opacity-95"
              >
                <Plus className="h-3.5 w-3.5" />
                Buat Tiket
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-avara-border bg-avara-subtle text-xs uppercase text-gray-600">
              <tr>
                <th className="px-5 py-3 font-semibold">No. Tiket</th>
                <th className="px-5 py-3 font-semibold">Lokasi / Aset</th>
                <th className="px-5 py-3 font-semibold">Kategori</th>
                <th className="px-5 py-3 font-semibold">Prioritas</th>
                <th className="px-5 py-3 font-semibold">Teknisi</th>
                <th className="px-5 py-3 font-semibold">Status</th>
                <th className="px-5 py-3 font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-avara-border">
              {tickets.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-sm text-gray-500">
                    Belum ada tiket maintenance pada scope Anda.
                  </td>
                </tr>
              ) : (
                tickets.map((t) => (
                  <tr key={t.id} className="hover:bg-avara-canvas">
                    <td className="px-5 py-3 font-mono text-xs font-semibold tabular-nums text-avara-navy">
                      {t.ticketNumber}
                    </td>
                    <td className="px-5 py-3 text-xs text-gray-700">
                      <div>{t.unit ? `Unit ${t.unit.unitCode}` : 'Area Umum'}</div>
                      {t.device && (
                        <button
                          type="button"
                          onClick={() => setHistoryDeviceId(t.device!.id)}
                          className="mt-0.5 inline-flex items-center gap-1 font-mono text-[11px] text-[#0B6B74] underline"
                        >
                          <History className="h-3 w-3" />
                          {t.device.deviceCode}
                        </button>
                      )}
                    </td>
                    <td className="px-5 py-3 text-xs font-medium text-gray-900">{t.category}</td>
                    <td className="px-5 py-3">
                      <StatusBadge label={t.priority} tone={priorityTone(t.priority)} />
                    </td>
                    <td className="px-5 py-3 text-xs text-gray-700">
                      {t.workOrder?.technician.fullName ?? 'Belum ditugaskan'}
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge label={t.status} tone={ticketTone(t.status)} />
                    </td>
                    <td className="px-5 py-3">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(t.id);
                          setUpdateStatus(t.status === 'ASSIGNED' ? 'IN_PROGRESS' : 'RESOLVED');
                        }}
                        className="rounded-lg border border-avara-border px-2.5 py-1 text-xs font-medium text-avara-navy hover:bg-avara-subtle"
                      >
                        Detail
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
      {historyDeviceId && historyQuery.data && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/35 p-4"
          onClick={() => setHistoryDeviceId(null)}
        >
          <div
            className="w-full max-w-lg rounded-xl border border-avara-border bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-avara-border pb-3">
              <div>
                <h3 className="text-sm font-semibold text-avara-navy">
                  Asset Maintenance History — {historyQuery.data.device.deviceCode}
                </h3>
                <p className="text-xs text-gray-500">{historyQuery.data.device.name}</p>
              </div>
              <button type="button" onClick={() => setHistoryDeviceId(null)} className="rounded p-1 hover:bg-gray-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <StatusBadge label={`Total Perbaikan: ${historyQuery.data.totalRepairsCount}`} tone="info" />
              {Object.entries(historyQuery.data.failureBreakdown).map(([k, v]) => (
                <StatusBadge key={k} label={`${k}: ${v}x`} tone="warning" />
              ))}
            </div>
            <div className="mt-4 max-h-64 space-y-2.5 overflow-y-auto">
              {historyQuery.data.records.map((r) => (
                <div key={r.id} className="rounded-lg border border-avara-border bg-avara-canvas p-3 text-xs">
                  <div className="flex justify-between font-semibold text-avara-navy">
                    <span>{r.failureCategory}</span>
                    <span className="font-mono text-gray-500">{formatJakartaDateTime(r.resolvedAt)}</span>
                  </div>
                  <p className="mt-1 text-gray-700">{r.summary}</p>
                  <div className="mt-1 text-[11px] text-gray-500">
                    Teknisi: {r.technician?.fullName ?? '-'} · Tiket: {r.ticket?.ticketNumber ?? '-'}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Create Ticket Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/35 p-4"
          onClick={() => setCreateOpen(false)}
        >
          <form
            onSubmit={handleCreateTicket}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-4 rounded-xl border border-avara-border bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-avara-navy">Buat Tiket Maintenance</h3>
              <button type="button" onClick={() => setCreateOpen(false)} className="p-1 text-gray-500">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-medium text-gray-700">Unit (Opsional)</label>
                <select
                  value={newUnitId}
                  onChange={(e) => setNewUnitId(e.target.value)}
                  className="w-full rounded-lg border border-avara-border px-3 py-2"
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
                <label className="mb-1 block font-medium text-gray-700">Perangkat / Aset (Opsional)</label>
                <select
                  value={newDeviceId}
                  onChange={(e) => setNewDeviceId(e.target.value)}
                  className="w-full rounded-lg border border-avara-border px-3 py-2"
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
                  <label className="mb-1 block font-medium text-gray-700">Kategori</label>
                  <input
                    required
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full rounded-lg border border-avara-border px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-gray-700">Prioritas</label>
                  <select
                    value={newPriority}
                    onChange={(e) => setNewPriority(e.target.value as 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL')}
                    className="w-full rounded-lg border border-avara-border px-3 py-2"
                  >
                    <option value="LOW">LOW</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="HIGH">HIGH</option>
                    <option value="CRITICAL">CRITICAL</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block font-medium text-gray-700">Deskripsi Keluhan</label>
                <textarea
                  required
                  minLength={10}
                  rows={3}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  className="w-full rounded-lg border border-avara-border px-3 py-2"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg border border-avara-border px-3.5 py-2 text-xs font-medium"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-avara-navy px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
              >
                Simpan Tiket
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Ticket Detail & Work Order Drawer */}
      {selectedId && detailQuery.data && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-black/30"
          onClick={() => setSelectedId(null)}
        >
          <div
            className="flex h-full w-full max-w-lg flex-col overflow-y-auto border-l border-avara-border bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-avara-border pb-4">
              <div>
                <div className="font-mono text-xs font-bold text-avara-navy">
                  {detailQuery.data.ticketNumber}
                </div>
                <div className="text-sm font-semibold text-gray-900">{detailQuery.data.category}</div>
              </div>
              <button type="button" onClick={() => setSelectedId(null)} className="rounded p-1 hover:bg-gray-100">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div className="flex flex-wrap gap-2">
                <StatusBadge label={detailQuery.data.status} tone={ticketTone(detailQuery.data.status)} />
                <StatusBadge label={detailQuery.data.priority} tone={priorityTone(detailQuery.data.priority)} />
                {detailQuery.data.unit && <StatusBadge label={`Unit ${detailQuery.data.unit.unitCode}`} tone="neutral" />}
              </div>
              <p className="rounded-lg bg-avara-canvas p-3 text-gray-800">{detailQuery.data.description}</p>

              {/* Assign Technician (Manager only) */}
              {canManage && (
                <div className="rounded-lg border border-avara-border p-3 space-y-2">
                  <div className="flex items-center gap-1.5 font-semibold text-avara-navy">
                    <Wrench className="h-3.5 w-3.5" />
                    Penugasan Teknisi (Work Order)
                  </div>
                  <select
                    value={assignTechId}
                    onChange={(e) => setAssignTechId(e.target.value)}
                    className="w-full rounded-lg border border-avara-border px-2.5 py-1.5"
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
                    className="w-full rounded-lg border border-avara-border px-2.5 py-1.5"
                  />
                  <button
                    type="button"
                    disabled={busy || !assignTechId}
                    onClick={() => void handleAssign()}
                    className="rounded-lg bg-avara-navy px-3 py-1.5 font-medium text-white disabled:opacity-50"
                  >
                    Tugaskan Teknisi
                  </button>
                </div>
              )}

              {/* Status Update */}
              <div className="rounded-lg border border-avara-border p-3 space-y-2">
                <div className="font-semibold text-avara-navy">Perbarui Progres / Penutupan</div>
                <select
                  value={updateStatus}
                  onChange={(e) => setUpdateStatus(e.target.value)}
                  className="w-full rounded-lg border border-avara-border px-2.5 py-1.5"
                >
                  <option value="UNDER_REVIEW">UNDER_REVIEW</option>
                  <option value="IN_PROGRESS">IN_PROGRESS</option>
                  <option value="WAITING_PART">WAITING_PART</option>
                  <option value="RESOLVED">RESOLVED</option>
                  <option value="CLOSED">CLOSED</option>
                </select>
                <textarea
                  rows={2}
                  placeholder="Catatan pengerjaan (wajib minimal 3 karakter)"
                  value={updateNote}
                  onChange={(e) => setUpdateNote(e.target.value)}
                  className="w-full rounded-lg border border-avara-border px-2.5 py-1.5"
                />
                {(updateStatus === 'RESOLVED' || updateStatus === 'CLOSED') && (
                  <input
                    placeholder="Ringkasan penyelesaian (masuk Asset Maintenance History)"
                    value={resolutionSummary}
                    onChange={(e) => setResolutionSummary(e.target.value)}
                    className="w-full rounded-lg border border-avara-border px-2.5 py-1.5"
                  />
                )}
                <button
                  type="button"
                  disabled={busy || updateNote.trim().length < 3}
                  onClick={() => void handleUpdateTicket()}
                  className="rounded-lg bg-[#0B6B74] px-3 py-1.5 font-medium text-white disabled:opacity-50"
                >
                  Simpan Pembaruan
                </button>
              </div>

              {/* Private MinIO Attachments */}
              <div className="rounded-lg border border-avara-border p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-avara-navy">Lampiran Bukti (Private MinIO)</span>
                  <div className="flex gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-avara-border px-2 py-1 hover:bg-avara-subtle">
                      <FileUp className="h-3 w-3" />
                      Before
                      <input type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => void handleFileUpload(e, 'BEFORE_WORK')} />
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-avara-border px-2 py-1 hover:bg-avara-subtle">
                      <FileUp className="h-3 w-3" />
                      After
                      <input type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => void handleFileUpload(e, 'AFTER_WORK')} />
                    </label>
                  </div>
                </div>
                {detailQuery.data.attachments.length === 0 ? (
                  <div className="text-gray-500">Belum ada lampiran.</div>
                ) : (
                  <div className="space-y-1.5">
                    {detailQuery.data.attachments.map((a) => (
                      <div key={a.id} className="flex items-center justify-between rounded bg-avara-subtle px-2.5 py-1.5">
                        <div>
                          <div className="font-medium text-gray-800">{a.fileName}</div>
                          <div className="text-[11px] text-gray-500">
                            {a.stage} · {Math.ceil(a.sizeBytes / 1024)} KB
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleOpenAttachment(a.id)}
                          className="font-medium text-[#0B6B74] underline"
                        >
                          Signed URL
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Timeline Updates */}
              <div className="space-y-2">
                <div className="font-semibold text-avara-navy">Riwayat Pembaruan</div>
                {detailQuery.data.updates.map((u) => (
                  <div key={u.id} className="rounded-lg bg-avara-canvas p-2.5">
                    <div className="flex justify-between text-[11px] text-gray-500">
                      <span className="font-semibold text-avara-navy">{u.nextStatus}</span>
                      <span>{formatJakartaDateTime(u.createdAt)}</span>
                    </div>
                    <p className="mt-1 text-gray-800">{u.note}</p>
                    <div className="mt-0.5 text-[11px] text-gray-500">Oleh: {u.actor.fullName}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
