'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Package, Plus, QrCode, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { apiRequest, formatJakartaDateTime } from '@/lib/api';
import type { CurrentStaffUser } from './app-shell';
import { StatusBadge, type BadgeTone } from './status-badge';

interface PackageRow {
  id: string;
  recipientName: string;
  courier: string;
  trackingNumber: string | null;
  notes: string | null;
  photoObjectPath: string | null;
  status: string;
  receivedAt: string;
  pickedUpAt: string | null;
  unit: { id: string; unitCode: string };
  receivedBy: { fullName: string };
  handedOverBy: { fullName: string } | null;
  pickedUpBy: { fullName: string } | null;
}

function pkgTone(status: string): BadgeTone {
  if (status === 'PICKED_UP') return 'success';
  if (status === 'READY_FOR_PICKUP') return 'info';
  if (status === 'NOTIFIED' || status === 'RECEIVED') return 'warning';
  return 'neutral';
}

export function PackagesPanel({ user }: { user: CurrentStaffUser }) {
  const qc = useQueryClient();
  const canManage = user.permissions.includes('packages:manage');
  const [unitId, setUnitId] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [courier, setCourier] = useState('JNE Express');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [notes, setNotes] = useState('');

  // Pickup QR verification state
  const [pickupPkgId, setPickupPkgId] = useState('');
  const [pickupToken, setPickupToken] = useState('');
  const [verifyInfo, setVerifyInfo] = useState<{ recipientName: string; unitCode: string; issuedFor: { fullName: string } } | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const pkgsQuery = useQuery({
    queryKey: ['packages-list'],
    queryFn: () => apiRequest<PackageRow[]>('/packages'),
  });

  const unitsQuery = useQuery({
    queryKey: ['units-for-pkg'],
    queryFn: () => apiRequest<Array<{ id: string; unitCode: string }>>('/units'),
    enabled: canManage,
  });

  async function handleLogPackage(e: React.FormEvent) {
    e.preventDefault();
    if (!unitId) return;
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest('/packages', {
        method: 'POST',
        body: JSON.stringify({
          unitId,
          recipientName,
          courier,
          trackingNumber: trackingNumber || undefined,
          notes: notes || undefined,
        }),
      });
      setRecipientName('');
      setTrackingNumber('');
      setNotes('');
      setFeedback({ type: 'ok', text: 'Paket berhasil dicatat dan notifikasi aman telah dikirim ke penghuni unit.' });
      await qc.invalidateQueries({ queryKey: ['packages-list'] });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal mencatat paket.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyPickup() {
    if (!pickupPkgId || !pickupToken.trim()) return;
    setBusy(true);
    setFeedback(null);
    setVerifyInfo(null);
    try {
      const res = await apiRequest<{
        recipientName: string;
        unitCode: string;
        issuedFor: { fullName: string };
      }>(`/packages/${pickupPkgId}/pickup/verify`, {
        method: 'POST',
        body: JSON.stringify({ token: pickupToken.trim() }),
      });
      setVerifyInfo(res);
      setFeedback({ type: 'ok', text: `Token QR VALID untuk Unit ${res.unitCode} (${res.issuedFor.fullName}). Siap diserahkan.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Verifikasi token gagal.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmPickup() {
    if (!pickupPkgId || !pickupToken.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest(`/packages/${pickupPkgId}/pickup/confirm`, {
        method: 'POST',
        body: JSON.stringify({ token: pickupToken.trim() }),
      });
      setPickupToken('');
      setVerifyInfo(null);
      setFeedback({ type: 'ok', text: 'Penyerahan paket dikonfirmasi (one-time QR dikonsumsi atomik).' });
      await qc.invalidateQueries({ queryKey: ['packages-list'] });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal konfirmasi serah terima.' });
    } finally {
      setBusy(false);
    }
  }

  const packages = pkgsQuery.data ?? [];
  const waitingPackages = packages.filter((p) => p.status !== 'PICKED_UP' && p.status !== 'RETURNED');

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

      {canManage && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Log Incoming Package */}
          <form onSubmit={handleLogPackage} className="space-y-3 rounded-xl border border-avara-border bg-white p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-avara-navy">
              <Plus className="h-4 w-4" />
              Catat Paket Masuk (Resepsionis)
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="mb-1 block font-medium text-gray-700">Unit Tujuan</label>
                <select
                  required
                  value={unitId}
                  onChange={(e) => setUnitId(e.target.value)}
                  className="w-full rounded-lg border border-avara-border px-2.5 py-2"
                >
                  <option value="">Pilih Unit...</option>
                  {(unitsQuery.data ?? []).map((u) => (
                    <option key={u.id} value={u.id}>
                      Unit {u.unitCode}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-medium text-gray-700">Kurir</label>
                <input
                  required
                  value={courier}
                  onChange={(e) => setCourier(e.target.value)}
                  className="w-full rounded-lg border border-avara-border px-2.5 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-gray-700">Nama Penerima</label>
                <input
                  required
                  placeholder="Nama pada label paket"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  className="w-full rounded-lg border border-avara-border px-2.5 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-gray-700">No. Resi (Opsional)</label>
                <input
                  placeholder="JNE-..."
                  value={trackingNumber}
                  onChange={(e) => setTrackingNumber(e.target.value)}
                  className="w-full rounded-lg border border-avara-border px-2.5 py-2"
                />
              </div>
            </div>
            <input
              placeholder="Catatan lokasi penyimpanan loker (opsional)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-avara-border px-2.5 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-avara-navy px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
            >
              Simpan &amp; Notifikasi Penghuni
            </button>
          </form>

          {/* One-Time QR Pickup Verification */}
          <div className="space-y-3 rounded-xl border border-avara-border bg-white p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-avara-navy">
              <QrCode className="h-4 w-4" />
              Verifikasi &amp; Serah Terima QR Pickup (One-Time)
            </div>
            <div className="space-y-2.5 text-xs">
              <select
                value={pickupPkgId}
                onChange={(e) => setPickupPkgId(e.target.value)}
                className="w-full rounded-lg border border-avara-border px-2.5 py-2"
              >
                <option value="">Pilih paket yang akan diambil...</option>
                {waitingPackages.map((p) => (
                  <option key={p.id} value={p.id}>
                    Unit {p.unit.unitCode} — {p.recipientName} ({p.courier}) [{p.status}]
                  </option>
                ))}
              </select>
              <input
                placeholder="Tempel token QR pickup (avp_...)"
                value={pickupToken}
                onChange={(e) => setPickupToken(e.target.value)}
                className="w-full rounded-lg border border-avara-border px-2.5 py-2 font-mono"
              />
              {verifyInfo && (
                <div className="rounded-lg border border-[#ABEFC6] bg-[#ECFDF3] p-2.5 text-[#067647]">
                  Terverifikasi: <strong>{verifyInfo.issuedFor.fullName}</strong> berhak mengambil paket Unit{' '}
                  <strong>{verifyInfo.unitCode}</strong> ({verifyInfo.recipientName}).
                </div>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy || !pickupPkgId || !pickupToken.trim()}
                  onClick={() => void handleVerifyPickup()}
                  className="rounded-lg border border-avara-navy px-3.5 py-2 font-medium text-avara-navy disabled:opacity-50"
                >
                  1. Cek Validitas QR
                </button>
                <button
                  type="button"
                  disabled={busy || !pickupPkgId || !pickupToken.trim()}
                  onClick={() => void handleConfirmPickup()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#067647] px-3.5 py-2 font-medium text-white disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  2. Konfirmasi Serah Terima
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Package Log Table */}
      <section className="rounded-xl border border-avara-border bg-white">
        <div className="flex items-center justify-between border-b border-avara-border px-5 py-4">
          <div className="flex items-center gap-2">
            <Package className="h-5 w-5 text-avara-navy" />
            <div>
              <h2 className="text-sm font-semibold text-avara-navy">Riwayat Paket Masuk &amp; Keluar</h2>
              <p className="text-xs text-gray-500">Mencatat petugas penerima, status QR pickup, dan petugas penyerah (FR-PKG-007..009).</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void pkgsQuery.refetch()}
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
                <th className="px-5 py-3 font-semibold">Unit</th>
                <th className="px-5 py-3 font-semibold">Penerima</th>
                <th className="px-5 py-3 font-semibold">Kurir / Resi</th>
                <th className="px-5 py-3 font-semibold">Diterima (WIB)</th>
                <th className="px-5 py-3 font-semibold">Status</th>
                <th className="px-5 py-3 font-semibold">Serah Terima</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-avara-border text-xs">
              {packages.map((p) => (
                <tr key={p.id} className="hover:bg-avara-canvas">
                  <td className="px-5 py-3 font-mono font-semibold text-avara-navy">{p.unit.unitCode}</td>
                  <td className="px-5 py-3 font-medium text-gray-900">{p.recipientName}</td>
                  <td className="px-5 py-3 text-gray-700">
                    <div>{p.courier}</div>
                    {p.trackingNumber && <div className="font-mono text-[11px] text-gray-500">{p.trackingNumber}</div>}
                  </td>
                  <td className="px-5 py-3 font-mono text-gray-600">{formatJakartaDateTime(p.receivedAt)}</td>
                  <td className="px-5 py-3">
                    <StatusBadge label={p.status} tone={pkgTone(p.status)} />
                  </td>
                  <td className="px-5 py-3 text-gray-600">
                    {p.pickedUpAt
                      ? `${p.handedOverBy?.fullName ?? '-'} → ${p.pickedUpBy?.fullName ?? '-'} (${formatJakartaDateTime(p.pickedUpAt)})`
                      : `Petugas masuk: ${p.receivedBy.fullName}`}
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
