'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Check, Plus, RefreshCw, X } from 'lucide-react';
import { useState } from 'react';
import { apiRequest, formatJakartaDateTime } from '@/lib/api';
import type { CurrentStaffUser } from './app-shell';
import { StatusBadge, type BadgeTone } from './status-badge';

interface FacilityItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  capacity: number;
  openTime: string;
  closeTime: string;
  minDurationMinutes: number;
  maxDurationMinutes: number;
  hourlyRateIdr: number;
  requiresApproval: boolean;
  cancellationPolicy: string;
  isActive: boolean;
}

interface BookingRow {
  id: string;
  startsAt: string;
  endsAt: string;
  guestCount: number;
  status: string;
  hourlyRateSnapshotIdr: number;
  totalAmountSnapshotIdr: number;
  paymentStatus: string;
  reviewNote: string | null;
  facility: { id: string; code: string; name: string };
  unit: { id: string; unitCode: string };
  bookedBy: { id: string; fullName: string };
}

function bookingTone(status: string): BadgeTone {
  if (status === 'CONFIRMED' || status === 'COMPLETED') return 'success';
  if (status === 'PENDING') return 'warning';
  if (status === 'REJECTED' || status === 'CANCELLED') return 'danger';
  return 'neutral';
}

function formatIdr(v: number) {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(v);
}

export function FacilitiesPanel({ user }: { user: CurrentStaffUser }) {
  const qc = useQueryClient();
  const canManage = user.permissions.includes('facilities:manage');
  const canApprove = user.permissions.includes('facilities:approve');
  const [createOpen, setCreateOpen] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [capacity, setCapacity] = useState(10);
  const [hourlyRateIdr, setHourlyRateIdr] = useState(100000);
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const facilitiesQuery = useQuery({
    queryKey: ['facilities-list'],
    queryFn: () => apiRequest<FacilityItem[]>('/facilities?includeInactive=true'),
  });

  const bookingsQuery = useQuery({
    queryKey: ['facility-bookings-list'],
    queryFn: () => apiRequest<BookingRow[]>('/facility-bookings'),
  });

  async function handleCreateFacility(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest('/facilities', {
        method: 'POST',
        body: JSON.stringify({
          code: code.toUpperCase(),
          name,
          capacity: Number(capacity),
          hourlyRateIdr: Number(hourlyRateIdr),
          requiresApproval,
        }),
      });
      setCreateOpen(false);
      setCode('');
      setName('');
      setFeedback({ type: 'ok', text: 'Fasilitas baru berhasil ditambahkan.' });
      await qc.invalidateQueries({ queryKey: ['facilities-list'] });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menambah fasilitas.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleReview(bookingId: string, decision: 'APPROVE' | 'REJECT') {
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest(`/facility-bookings/${bookingId}/review`, {
        method: 'PATCH',
        body: JSON.stringify({
          decision,
          reviewNote: decision === 'APPROVE' ? 'Disetujui oleh Building Manager.' : 'Ditolak oleh Building Manager.',
        }),
      });
      setFeedback({ type: 'ok', text: `Booking berhasil di-${decision}.` });
      await qc.invalidateQueries({ queryKey: ['facility-bookings-list'] });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal meninjau booking.' });
    } finally {
      setBusy(false);
    }
  }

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

      {/* Facility Registry Cards */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-avara-navy">Daftar Fasilitas AVARA Residence</h2>
            <p className="text-xs text-gray-500">
              Anti-overbooking konkuren dilindungi langsung oleh PostgreSQL GiST Exclusion Constraint (FR-FAC-004).
            </p>
          </div>
          {canManage && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-avara-navy px-3 py-1.5 text-xs font-medium text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Fasilitas
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {(facilitiesQuery.data ?? []).map((f) => (
            <div key={f.id} className="rounded-xl border border-avara-border bg-white p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-mono text-[11px] font-semibold text-gray-500">{f.code}</div>
                  <div className="text-sm font-semibold text-avara-navy">{f.name}</div>
                </div>
                <StatusBadge
                  label={f.requiresApproval ? 'APPROVAL' : 'AUTO-CONFIRM'}
                  tone={f.requiresApproval ? 'warning' : 'success'}
                />
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1 text-xs text-gray-600">
                <div>Kapasitas: <strong className="font-mono">{f.capacity}</strong> org</div>
                <div>Jam: <strong className="font-mono">{f.openTime}–{f.closeTime}</strong></div>
                <div>Durasi: <strong className="font-mono">{f.minDurationMinutes}–{f.maxDurationMinutes}m</strong></div>
                <div>Tarif: <strong className="font-mono">{formatIdr(f.hourlyRateIdr)}/jam</strong></div>
              </div>
              <p className="text-[11px] text-gray-500">{f.cancellationPolicy}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Bookings Table */}
      <section className="rounded-xl border border-avara-border bg-white">
        <div className="flex items-center justify-between border-b border-avara-border px-5 py-4">
          <div className="flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-avara-navy" />
            <div>
              <h2 className="text-sm font-semibold text-avara-navy">Reservasi &amp; Approval Fasilitas</h2>
              <p className="text-xs text-gray-500">Nominal biaya dicatat sebagai snapshot saat booking dibuat (FR-FAC-005).</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void bookingsQuery.refetch()}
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
                <th className="px-5 py-3 font-semibold">Fasilitas</th>
                <th className="px-5 py-3 font-semibold">Unit / Pemesan</th>
                <th className="px-5 py-3 font-semibold">Jadwal (WIB)</th>
                <th className="px-5 py-3 font-semibold">Tarif Snapshot</th>
                <th className="px-5 py-3 font-semibold">Status</th>
                <th className="px-5 py-3 font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-avara-border text-xs">
              {(bookingsQuery.data ?? []).length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-gray-500">
                    Belum ada reservasi fasilitas.
                  </td>
                </tr>
              ) : (
                (bookingsQuery.data ?? []).map((b) => (
                  <tr key={b.id} className="hover:bg-avara-canvas">
                    <td className="px-5 py-3 font-semibold text-avara-navy">{b.facility.name}</td>
                    <td className="px-5 py-3">
                      <span className="font-mono font-semibold">Unit {b.unit.unitCode}</span>
                      <div className="text-[11px] text-gray-500">{b.bookedBy.fullName} ({b.guestCount} org)</div>
                    </td>
                    <td className="px-5 py-3 font-mono text-[11px] text-gray-700">
                      <div>{formatJakartaDateTime(b.startsAt)}</div>
                      <div>s/d {formatJakartaDateTime(b.endsAt)}</div>
                    </td>
                    <td className="px-5 py-3 font-mono tabular-nums font-semibold text-gray-900">
                      {formatIdr(b.totalAmountSnapshotIdr)}
                      <div className="text-[10px] font-normal text-gray-500">{b.paymentStatus}</div>
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge label={b.status} tone={bookingTone(b.status)} />
                    </td>
                    <td className="px-5 py-3">
                      {canApprove && b.status === 'PENDING' && (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReview(b.id, 'APPROVE')}
                            className="inline-flex items-center gap-1 rounded bg-[#067647] px-2.5 py-1 text-white"
                          >
                            <Check className="h-3 w-3" /> Setujui
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReview(b.id, 'REJECT')}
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

      {createOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/35 p-4"
          onClick={() => setCreateOpen(false)}
        >
          <form
            onSubmit={handleCreateFacility}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-3 rounded-xl border border-avara-border bg-white p-6 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-avara-navy">Tambah Fasilitas Baru</h3>
              <button type="button" onClick={() => setCreateOpen(false)}><X className="h-4 w-4" /></button>
            </div>
            <input
              required
              placeholder="Kode (mis. FAC-THEATER-01)"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="w-full rounded-lg border border-avara-border px-3 py-2 font-mono uppercase"
            />
            <input
              required
              placeholder="Nama Fasilitas"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-avara-border px-3 py-2"
            />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-gray-600">Kapasitas</label>
                <input
                  type="number"
                  min={1}
                  value={capacity}
                  onChange={(e) => setCapacity(Number(e.target.value))}
                  className="w-full rounded-lg border border-avara-border px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block text-gray-600">Tarif per Jam (IDR)</label>
                <input
                  type="number"
                  min={0}
                  step={10000}
                  value={hourlyRateIdr}
                  onChange={(e) => setHourlyRateIdr(Number(e.target.value))}
                  className="w-full rounded-lg border border-avara-border px-3 py-2"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-gray-700">
              <input
                type="checkbox"
                checked={requiresApproval}
                onChange={(e) => setRequiresApproval(e.target.checked)}
              />
              Memerlukan persetujuan Building Manager
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg border border-avara-border px-3 py-2">
                Batal
              </button>
              <button type="submit" disabled={busy} className="rounded-lg bg-avara-navy px-4 py-2 font-medium text-white">
                Simpan
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
