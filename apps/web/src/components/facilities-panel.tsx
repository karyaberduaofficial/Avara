'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarDays,
  Check,
  Clock,
  ImagePlus,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useState, type ChangeEvent } from 'react';
import { API_BASE, apiRequest, formatJakartaDateTime } from '@/lib/api';
import type { CurrentStaffUser } from './app-shell';
import { AvaraDialog } from './avara-dialog';
import { SmartImage } from './smart-image';
import { StatusBadge, type BadgeTone } from './status-badge';
import { useToast } from './toast-provider';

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
  hasCustomImage?: boolean;
  imageUrl?: string | null;
}

interface PendingImageUpload {
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  contentBase64: string;
  previewUrl: string;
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
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(v);
}

function defaultFacilityPhoto(code: string, name: string): string {
  const key = `${code} ${name}`.toLowerCase();
  if (key.includes('bbq') || key.includes('lounge') || key.includes('rooftop') || key.includes('sky')) {
    return '/images/facility-bbq-lounge.jpg';
  }
  if (key.includes('yoga') || key.includes('wellness') || key.includes('gym') || key.includes('studio')) {
    return '/images/facility-wellness.jpg';
  }
  if (key.includes('meet') || key.includes('board') || key.includes('work')) {
    return '/images/facility-meeting.jpg';
  }
  return '/images/hero-residence.jpg';
}

function resolvedFacilityPhoto(f: FacilityItem): string {
  if (f.imageUrl) {
    return f.imageUrl.startsWith('http') ? f.imageUrl : `${API_BASE}${f.imageUrl}`;
  }
  return defaultFacilityPhoto(f.code, f.name);
}

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

async function readFileAsImageUpload(file: File): Promise<PendingImageUpload> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error('Format gambar harus JPG, PNG, atau WebP.');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('Ukuran gambar maksimal 5 MB.');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });
  return {
    fileName: file.name,
    mimeType: file.type as PendingImageUpload['mimeType'],
    contentBase64: dataUrl,
    previewUrl: dataUrl,
  };
}

export function FacilitiesPanel({ user }: { user: CurrentStaffUser }) {
  const qc = useQueryClient();
  const { notify } = useToast();
  const canManage = user.permissions.includes('facilities:manage');
  const canApprove = user.permissions.includes('facilities:approve');

  // Create Facility state
  const [createOpen, setCreateOpen] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [capacity, setCapacity] = useState(10);
  const [hourlyRateIdr, setHourlyRateIdr] = useState(100000);
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [createImage, setCreateImage] = useState<PendingImageUpload | null>(null);

  // Edit Facility & Image state
  const [editTarget, setEditTarget] = useState<FacilityItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editCapacity, setEditCapacity] = useState(10);
  const [editOpenTime, setEditOpenTime] = useState('07:00');
  const [editCloseTime, setEditCloseTime] = useState('22:00');
  const [editRate, setEditRate] = useState(0);
  const [editApproval, setEditApproval] = useState(false);
  const [editImage, setEditImage] = useState<PendingImageUpload | null>(null);
  const [editRemoveImage, setEditRemoveImage] = useState(false);

  const [busy, setBusy] = useState(false);

  const facilitiesQuery = useQuery({
    queryKey: ['facilities-list'],
    queryFn: () => apiRequest<FacilityItem[]>('/facilities?includeInactive=true'),
  });

  const bookingsQuery = useQuery({
    queryKey: ['facility-bookings-list'],
    queryFn: () => apiRequest<BookingRow[]>('/facility-bookings'),
  });

  function openEditFacility(f: FacilityItem) {
    setEditTarget(f);
    setEditName(f.name);
    setEditCapacity(f.capacity);
    setEditOpenTime(f.openTime);
    setEditCloseTime(f.closeTime);
    setEditRate(f.hourlyRateIdr);
    setEditApproval(f.requiresApproval);
    setEditImage(null);
    setEditRemoveImage(false);
  }

  async function handleSelectCreateImage(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const uploaded = await readFileAsImageUpload(file);
      setCreateImage(uploaded);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memilih gambar.', 'danger');
    }
  }

  async function handleSelectEditImage(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const uploaded = await readFileAsImageUpload(file);
      setEditImage(uploaded);
      setEditRemoveImage(false);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memilih gambar.', 'danger');
    }
  }

  async function handleCreateFacility(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/facilities', {
        method: 'POST',
        body: JSON.stringify({
          code: code.toUpperCase(),
          name,
          capacity: Number(capacity),
          hourlyRateIdr: Number(hourlyRateIdr),
          requiresApproval,
          ...(createImage
            ? {
                image: {
                  fileName: createImage.fileName,
                  mimeType: createImage.mimeType,
                  contentBase64: createImage.contentBase64,
                },
              }
            : {}),
        }),
      });
      setCreateOpen(false);
      setCode('');
      setName('');
      setCreateImage(null);
      notify('Fasilitas baru beserta gambar berhasil disimpan.', 'success');
      await qc.invalidateQueries({ queryKey: ['facilities-list'] });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menambah fasilitas.', 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateFacility(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    setBusy(true);
    try {
      await apiRequest(`/facilities/${editTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editName.trim(),
          capacity: Number(editCapacity),
          openTime: editOpenTime,
          closeTime: editCloseTime,
          hourlyRateIdr: Number(editRate),
          requiresApproval: editApproval,
          ...(editRemoveImage ? { removeImage: true } : {}),
          ...(editImage
            ? {
                image: {
                  fileName: editImage.fileName,
                  mimeType: editImage.mimeType,
                  contentBase64: editImage.contentBase64,
                },
              }
            : {}),
        }),
      });
      setEditTarget(null);
      setEditImage(null);
      setEditRemoveImage(false);
      notify('Perubahan fasilitas & gambar berhasil disimpan.', 'success');
      await qc.invalidateQueries({ queryKey: ['facilities-list'] });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan perubahan fasilitas.', 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function handleReview(bookingId: string, decision: 'APPROVE' | 'REJECT') {
    setBusy(true);
    try {
      await apiRequest(`/facility-bookings/${bookingId}/review`, {
        method: 'PATCH',
        body: JSON.stringify({
          decision,
          reviewNote:
            decision === 'APPROVE'
              ? 'Disetujui oleh Building Manager.'
              : 'Ditolak oleh Building Manager.',
        }),
      });
      notify(`Reservasi fasilitas berhasil di-${decision}.`, 'success');
      await qc.invalidateQueries({ queryKey: ['facility-bookings-list'] });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal meninjau booking.', 'danger');
    } finally {
      setBusy(false);
    }
  }

  const editPreviewSrc = editImage
    ? editImage.previewUrl
    : editTarget && !editRemoveImage
      ? resolvedFacilityPhoto(editTarget)
      : editTarget
        ? defaultFacilityPhoto(editTarget.code, editTarget.name)
        : '';

  return (
    <div className="space-y-6">
      {/* Facility Showcase Photo Cards */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-avara-navy">Katalog Fasilitas AVARA Residence</h2>
            <p className="text-xs text-avara-muted">
              Kelola foto dan detail fasilitas properti. Anti-overbooking dijaga oleh PostgreSQL GiST Exclusion Constraint.
            </p>
          </div>
          {canManage && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex h-10 items-center gap-1.5 rounded-inner bg-avara-navy px-4 text-xs font-semibold text-white transition hover:bg-avara-navy-hover"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Fasilitas
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {(facilitiesQuery.data ?? []).map((f) => (
            <article key={f.id} className="avara-surface group overflow-hidden">
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-avara-navy">
                <SmartImage
                  src={resolvedFacilityPhoto(f)}
                  alt={f.name}
                  fallbackLabel={f.name}
                  className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-avara-navy-deep/80 via-avara-navy-deep/10 to-transparent" />
                <div className="absolute left-3.5 right-3.5 top-3.5 flex items-center justify-between gap-2">
                  <StatusBadge
                    label={f.requiresApproval ? 'APPROVAL' : 'AUTO-CONFIRM'}
                    tone={f.requiresApproval ? 'warning' : 'success'}
                  />
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => openEditFacility(f)}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/25 bg-avara-navy/85 px-2.5 py-1 text-[11px] font-semibold text-avara-gold-bg backdrop-blur-sm transition hover:bg-avara-navy"
                    >
                      <Pencil className="h-3 w-3" />
                      Edit &amp; Foto
                    </button>
                  )}
                </div>
                <div className="absolute bottom-3.5 left-3.5 right-3.5 flex items-end justify-between gap-2 text-white">
                  <div>
                    <div className="font-mono text-[10px] font-bold tracking-wider text-avara-gold-bg">
                      {f.code}
                    </div>
                    <h3 className="text-base font-bold leading-snug">{f.name}</h3>
                  </div>
                  <div className="shrink-0 rounded-lg bg-avara-navy/85 px-2.5 py-1 font-mono text-xs font-bold text-avara-gold-bg backdrop-blur-sm">
                    {f.hourlyRateIdr === 0 ? 'GRATIS' : `${formatIdr(f.hourlyRateIdr)}/jam`}
                  </div>
                </div>
              </div>

              <div className="space-y-3 p-5">
                <div className="grid grid-cols-2 gap-2.5 text-xs text-avara-ink">
                  <div className="flex items-center gap-1.5 rounded-lg bg-avara-canvas px-2.5 py-1.5">
                    <Users className="h-3.5 w-3.5 text-avara-gold" />
                    <span>
                      Kapasitas <strong className="font-mono">{f.capacity}</strong> org
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-lg bg-avara-canvas px-2.5 py-1.5">
                    <Clock className="h-3.5 w-3.5 text-avara-gold" />
                    <span className="font-mono font-semibold">
                      {f.openTime}–{f.closeTime}
                    </span>
                  </div>
                </div>
                <p className="text-[11px] leading-relaxed text-avara-muted">
                  Durasi {f.minDurationMinutes}–{f.maxDurationMinutes} menit · {f.cancellationPolicy}
                </p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Bookings & Approval Queue Table */}
      <section className="avara-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-avara-border px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-avara-gold-bg text-avara-gold">
              <CalendarDays className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-avara-navy">Reservasi &amp; Approval Fasilitas</h2>
              <p className="text-xs text-avara-muted">
                Tarif dicatat sebagai snapshot tetap saat reservasi dibuat.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void bookingsQuery.refetch()}
            className="inline-flex h-9 items-center gap-1.5 rounded-inner border border-avara-border bg-white px-3 text-xs font-semibold text-avara-navy hover:bg-avara-subtle"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Segarkan
          </button>
        </div>

        <div tabIndex={0} role="region" aria-label="Tabel reservasi fasilitas" className="avara-table-region">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-avara-border bg-avara-subtle/80 text-[11px] uppercase tracking-wider text-avara-muted">
              <tr>
                <th className="px-6 py-3 font-semibold">Fasilitas</th>
                <th className="px-6 py-3 font-semibold">Unit / Pemesan</th>
                <th className="px-6 py-3 font-semibold">Jadwal (WIB)</th>
                <th className="px-6 py-3 font-semibold">Tarif Snapshot</th>
                <th className="px-6 py-3 font-semibold">Status</th>
                <th className="px-6 py-3 font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-avara-border/70 text-xs">
              {(bookingsQuery.data ?? []).length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-10 text-center text-sm text-avara-muted">
                    Belum ada reservasi fasilitas.
                  </td>
                </tr>
              ) : (
                (bookingsQuery.data ?? []).map((b) => (
                  <tr key={b.id} className="hover:bg-avara-canvas/70">
                    <td className="px-6 py-3.5 font-bold text-avara-navy">{b.facility.name}</td>
                    <td className="px-6 py-3.5">
                      <span className="font-mono font-bold text-avara-navy">Unit {b.unit.unitCode}</span>
                      <div className="text-[11px] text-avara-muted">
                        {b.bookedBy.fullName} · {b.guestCount} tamu
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-6 py-3.5 font-mono text-[11px] text-avara-ink">
                      <div>{formatJakartaDateTime(b.startsAt)}</div>
                      <div className="text-avara-muted">s/d {formatJakartaDateTime(b.endsAt)}</div>
                    </td>
                    <td className="px-6 py-3.5 font-mono font-bold tabular-nums text-avara-ink">
                      {formatIdr(b.totalAmountSnapshotIdr)}
                      <div className="text-[10px] font-medium text-avara-muted">{b.paymentStatus}</div>
                    </td>
                    <td className="px-6 py-3.5">
                      <StatusBadge label={b.status} tone={bookingTone(b.status)} />
                    </td>
                    <td className="px-6 py-3.5">
                      {canApprove && b.status === 'PENDING' ? (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReview(b.id, 'APPROVE')}
                            className="inline-flex items-center gap-1 rounded-lg bg-avara-sage px-3 py-1.5 font-semibold text-white hover:opacity-95"
                          >
                            <Check className="h-3 w-3" /> Setujui
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReview(b.id, 'REJECT')}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#FBCAC5] bg-[#FEF3F2] px-3 py-1.5 font-semibold text-avara-coral hover:bg-red-100"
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

      {/* Add Facility Native Dialog with Image Upload */}
      <AvaraDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Tambah Fasilitas Baru"
        subtitle="Fasilitas aktif beserta fotonya akan langsung tampil di Web & Mobile."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleCreateFacility} className="space-y-4 text-xs">
          {/* Image Upload Preview */}
          <div>
            <label className="mb-1.5 block font-semibold text-avara-navy">
              Foto Fasilitas (JPG / PNG / WebP, maks. 5 MB)
            </label>
            {createImage ? (
              <div className="relative overflow-hidden rounded-inner border border-avara-border">
                <img
                  src={createImage.previewUrl}
                  alt="Preview foto fasilitas baru"
                  className="aspect-[16/9] w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => setCreateImage(null)}
                  className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-lg bg-avara-coral px-2.5 py-1 text-[11px] font-semibold text-white shadow"
                >
                  <Trash2 className="h-3 w-3" /> Hapus Foto
                </button>
              </div>
            ) : (
              <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-inner border border-dashed border-avara-border-strong bg-avara-canvas px-4 py-6 text-center transition hover:border-avara-navy hover:bg-avara-subtle/70">
                <ImagePlus className="h-6 w-6 text-avara-gold" />
                <div className="font-semibold text-avara-navy">Pilih Foto Fasilitas dari Perangkat</div>
                <div className="text-[11px] text-avara-muted">
                  Opsional — bila kosong akan memakai foto arsitektural bawaan AVARA.
                </div>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => void handleSelectCreateImage(e)}
                />
              </label>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block font-semibold text-avara-navy">Kode Fasilitas</label>
              <input
                required
                autoFocus
                placeholder="Mis. FAC-THEATER-01"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="avara-input h-10 w-full px-3 font-mono uppercase"
              />
            </div>
            <div>
              <label className="mb-1.5 block font-semibold text-avara-navy">Nama Fasilitas</label>
              <input
                required
                placeholder="Mis. Private Screening Theater"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="avara-input h-10 w-full px-3"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block font-semibold text-avara-navy">Kapasitas (Orang)</label>
              <input
                type="number"
                min={1}
                value={capacity}
                onChange={(e) => setCapacity(Number(e.target.value))}
                className="avara-input h-10 w-full px-3"
              />
            </div>
            <div>
              <label className="mb-1.5 block font-semibold text-avara-navy">Tarif / Jam (IDR)</label>
              <input
                type="number"
                min={0}
                step={10000}
                value={hourlyRateIdr}
                onChange={(e) => setHourlyRateIdr(Number(e.target.value))}
                className="avara-input h-10 w-full px-3 font-mono"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 rounded-inner border border-avara-border bg-avara-canvas p-3 text-avara-ink">
            <input
              type="checkbox"
              checked={requiresApproval}
              onChange={(e) => setRequiresApproval(e.target.checked)}
              className="h-4 w-4 rounded accent-avara-navy"
            />
            <span className="font-medium">Memerlukan persetujuan Building Manager sebelum konfirmasi</span>
          </label>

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
              {busy ? 'Menyimpan...' : 'Simpan Fasilitas'}
            </button>
          </div>
        </form>
      </AvaraDialog>

      {/* Edit Saved Facility & Edit/Replace/Remove Image Dialog */}
      <AvaraDialog
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={editTarget ? `Edit Fasilitas — ${editTarget.code}` : 'Edit Fasilitas'}
        subtitle="Tambahkan, ganti, atau reset foto fasilitas serta perbarui rincian operasional."
        maxWidthClass="max-w-lg"
      >
        {editTarget && (
          <form onSubmit={handleUpdateFacility} className="space-y-4 text-xs">
            {/* Image Editor Section */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-avara-navy">Foto Fasilitas Saat Ini</label>
                {editImage ? (
                  <StatusBadge label="Foto Baru Siap Disimpan" tone="info" />
                ) : editRemoveImage ? (
                  <StatusBadge label="Akan Kembali ke Foto Default" tone="warning" />
                ) : editTarget.hasCustomImage ? (
                  <StatusBadge label="Foto Kustom Aktif" tone="success" />
                ) : (
                  <StatusBadge label="Foto Bawaan AVARA" tone="neutral" />
                )}
              </div>

              <div className="relative overflow-hidden rounded-inner border border-avara-border bg-avara-navy">
                <img
                  src={editPreviewSrc}
                  alt={editName}
                  className="aspect-[16/9] w-full object-cover"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-inner border border-avara-navy bg-white px-3.5 font-semibold text-avara-navy transition hover:bg-avara-canvas">
                  <ImagePlus className="h-3.5 w-3.5 text-avara-gold" />
                  {editImage || editTarget.hasCustomImage ? 'Ganti Foto Baru' : 'Tambah Foto Fasilitas'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => void handleSelectEditImage(e)}
                  />
                </label>

                {(editImage || (editTarget.hasCustomImage && !editRemoveImage)) && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditImage(null);
                      setEditRemoveImage(true);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-inner border border-[#FBCAC5] bg-[#FEF3F2] px-3 font-semibold text-avara-coral hover:bg-red-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Hapus Foto Kustom
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block font-semibold text-avara-navy">Nama Fasilitas</label>
              <input
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="avara-input h-10 w-full px-3"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block font-semibold text-avara-navy">Kapasitas (Orang)</label>
                <input
                  type="number"
                  min={1}
                  value={editCapacity}
                  onChange={(e) => setEditCapacity(Number(e.target.value))}
                  className="avara-input h-10 w-full px-3"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-semibold text-avara-navy">Tarif / Jam (IDR)</label>
                <input
                  type="number"
                  min={0}
                  step={10000}
                  value={editRate}
                  onChange={(e) => setEditRate(Number(e.target.value))}
                  className="avara-input h-10 w-full px-3 font-mono"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-semibold text-avara-navy">Jam Buka (HH:MM)</label>
                <input
                  required
                  value={editOpenTime}
                  onChange={(e) => setEditOpenTime(e.target.value)}
                  className="avara-input h-10 w-full px-3 font-mono"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-semibold text-avara-navy">Jam Tutup (HH:MM)</label>
                <input
                  required
                  value={editCloseTime}
                  onChange={(e) => setEditCloseTime(e.target.value)}
                  className="avara-input h-10 w-full px-3 font-mono"
                />
              </div>
            </div>

            <label className="flex items-center gap-2.5 rounded-inner border border-avara-border bg-avara-canvas p-3 text-avara-ink">
              <input
                type="checkbox"
                checked={editApproval}
                onChange={(e) => setEditApproval(e.target.checked)}
                className="h-4 w-4 rounded accent-avara-navy"
              />
              <span className="font-medium">Memerlukan persetujuan Building Manager</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="h-10 rounded-inner border border-avara-border px-4 font-semibold text-avara-ink"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-10 rounded-inner bg-avara-navy px-5 font-semibold text-white disabled:opacity-50"
              >
                {busy ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        )}
      </AvaraDialog>
    </div>
  );
}
