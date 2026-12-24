'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Copy, Package, Plus, QrCode, RefreshCw, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { apiRequest, formatJakartaDateTime } from '@/lib/api';
import type { CurrentStaffUser } from './app-shell';
import { StatusBadge, type BadgeTone } from './status-badge';
import { useToast } from './toast-provider';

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
  const { notify } = useToast();
  const canManage = user.permissions.includes('packages:manage');

  const [unitId, setUnitId] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [courier, setCourier] = useState('JNE Express');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [notes, setNotes] = useState('');

  const [pickupPkgId, setPickupPkgId] = useState('');
  const [pickupToken, setPickupToken] = useState('');
  const [demoPickupInfo, setDemoPickupInfo] = useState<{
    token: string;
    issuedForName: string;
    unitCode: string;
  } | null>(null);
  const [verifyInfo, setVerifyInfo] = useState<{
    recipientName: string;
    unitCode: string;
    issuedFor: { fullName: string };
  } | null>(null);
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
      notify('Paket berhasil dicatat & notifikasi aman terkirim ke penghuni unit.', 'success');
      await qc.invalidateQueries({ queryKey: ['packages-list'] });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mencatat paket.', 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyPickup() {
    if (!pickupPkgId || !pickupToken.trim()) return;
    setBusy(true);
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
      notify(`Token QR VALID untuk Unit ${res.unitCode} (${res.issuedFor.fullName}).`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Verifikasi token gagal.', 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function handleIssueDemoPickupToken() {
    const targetId = pickupPkgId || waitingPackages[0]?.id;
    if (!targetId) {
      notify('Belum ada paket menunggu yang dapat dibuatkan token pickup.', 'danger');
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest<{
        packageId: string;
        pickupQrPayload: string;
        issuedForName: string;
        unitCode: string;
      }>(`/packages/${targetId}/pickup-token-demo`, {
        method: 'POST',
        body: '{}',
      });
      setPickupPkgId(res.packageId);
      setPickupToken(res.pickupQrPayload);
      setDemoPickupInfo({
        token: res.pickupQrPayload,
        issuedForName: res.issuedForName,
        unitCode: res.unitCode,
      });
      notify(
        `Token QR Pickup aktif diterbitkan untuk Unit ${res.unitCode} (${res.issuedForName}).`,
        'success',
      );
      await qc.invalidateQueries({ queryKey: ['packages-list'] });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal membuat token pickup uji.', 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmPickup() {
    if (!pickupPkgId || !pickupToken.trim()) return;
    setBusy(true);
    try {
      await apiRequest(`/packages/${pickupPkgId}/pickup/confirm`, {
        method: 'POST',
        body: JSON.stringify({ token: pickupToken.trim() }),
      });
      setPickupToken('');
      setDemoPickupInfo(null);
      setVerifyInfo(null);
      notify('Penyerahan paket dikonfirmasi (one-time QR dikonsumsi atomik).', 'success');
      await qc.invalidateQueries({ queryKey: ['packages-list'] });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal konfirmasi serah terima.', 'danger');
    } finally {
      setBusy(false);
    }
  }

  const packages = pkgsQuery.data ?? [];
  const waitingPackages = packages.filter((p) => p.status !== 'PICKED_UP' && p.status !== 'RETURNED');
  const pickedUpCount = packages.filter((p) => p.status === 'PICKED_UP').length;
  const readyCount = packages.filter((p) => p.status === 'READY_FOR_PICKUP').length;

  return (
    <div className="space-y-6">
      {/* Status KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="avara-surface flex items-center justify-between p-5">
          <div>
            <div className="text-xs font-semibold text-avara-muted">Menunggu Diambil</div>
            <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-avara-navy">
              {waitingPackages.length}
            </div>
          </div>
          <StatusBadge label="WAITING PICKUP" tone="warning" />
        </div>
        <div className="avara-surface flex items-center justify-between p-5">
          <div>
            <div className="text-xs font-semibold text-avara-muted">QR Pickup Aktif</div>
            <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-avara-navy">
              {readyCount}
            </div>
          </div>
          <StatusBadge label="READY FOR PICKUP" tone="info" />
        </div>
        <div className="avara-surface flex items-center justify-between p-5">
          <div>
            <div className="text-xs font-semibold text-avara-muted">Sudah Diserahkan</div>
            <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-avara-navy">
              {pickedUpCount}
            </div>
          </div>
          <StatusBadge label="PICKED UP" tone="success" />
        </div>
      </div>

      {canManage && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Log Incoming Package */}
          <form onSubmit={handleLogPackage} className="avara-surface space-y-4 p-6">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-avara-navy text-avara-gold-accent">
                <Plus className="h-4.5 w-4.5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-avara-navy">Catat Paket Masuk (Resepsionis)</h2>
                <p className="text-xs text-avara-muted">
                  Otomatis mengirim notifikasi zero-PII ke aplikasi penghuni unit.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block font-semibold text-avara-navy">Unit Tujuan</label>
                <select
                  required
                  value={unitId}
                  onChange={(e) => setUnitId(e.target.value)}
                  className="avara-input h-10 w-full px-3"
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
                <label className="mb-1.5 block font-semibold text-avara-navy">Kurir</label>
                <input
                  required
                  value={courier}
                  onChange={(e) => setCourier(e.target.value)}
                  className="avara-input h-10 w-full px-3"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-semibold text-avara-navy">Nama Penerima</label>
                <input
                  required
                  placeholder="Nama pada label paket"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  className="avara-input h-10 w-full px-3"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-semibold text-avara-navy">No. Resi (Opsional)</label>
                <input
                  placeholder="JNE-..."
                  value={trackingNumber}
                  onChange={(e) => setTrackingNumber(e.target.value)}
                  className="avara-input h-10 w-full px-3 font-mono"
                />
              </div>
            </div>

            <input
              placeholder="Catatan lokasi loker penyimpanan (opsional)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="avara-input h-10 w-full px-3 text-xs"
            />

            <button
              type="submit"
              disabled={busy}
              className="h-10 w-full rounded-inner bg-avara-navy px-4 text-xs font-semibold text-white transition hover:bg-avara-navy-hover disabled:opacity-50"
            >
              Simpan &amp; Notifikasi Penghuni
            </button>
          </form>

          {/* One-Time QR Pickup Verification */}
          <div className="avara-surface space-y-4 p-6">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-avara-gold-bg text-avara-gold">
                <QrCode className="h-4.5 w-4.5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-avara-navy">
                  Verifikasi &amp; Serah Terima QR Pickup
                </h2>
                <p className="text-xs text-avara-muted">
                  Token <code className="font-mono">avp_</code> bersifat satu kali pakai dan dikonsumsi atomik.
                </p>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <select
                value={pickupPkgId}
                onChange={(e) => setPickupPkgId(e.target.value)}
                className="avara-input h-10 w-full px-3"
              >
                <option value="">Pilih paket yang akan diserahkan...</option>
                {waitingPackages.map((p) => (
                  <option key={p.id} value={p.id}>
                    Unit {p.unit.unitCode} — {p.recipientName} ({p.courier}) [{p.status}]
                  </option>
                ))}
              </select>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-avara-navy">Token QR Pickup</span>
                <button
                  type="button"
                  disabled={busy || waitingPackages.length === 0}
                  onClick={() => void handleIssueDemoPickupToken()}
                  className="inline-flex items-center gap-1 rounded-md border border-avara-gold-border bg-avara-gold-bg px-2.5 py-1 text-[11px] font-semibold text-avara-navy transition hover:bg-avara-gold-border/50 disabled:opacity-50"
                >
                  <Sparkles className="h-3 w-3 text-avara-gold" />
                  Buat Token Uji Pickup (avp_...)
                </button>
              </div>
              <input
                placeholder="Klik 'Buat Token Uji Pickup' atau tempel token avp_..."
                value={pickupToken}
                onChange={(e) => setPickupToken(e.target.value)}
                className="avara-input h-10 w-full px-3 font-mono"
              />
              {demoPickupInfo && (
                <div className="flex items-center justify-between gap-2 rounded-inner border border-avara-gold-border bg-avara-gold-bg/60 px-3 py-2 text-[11px] text-avara-navy">
                  <span className="truncate">
                    Unit <strong>{demoPickupInfo.unitCode}</strong> · {demoPickupInfo.issuedForName}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(demoPickupInfo.token);
                      notify('Token avp_ disalin ke clipboard.', 'info');
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-avara-border bg-white px-2 py-1 text-[11px] font-semibold text-avara-navy hover:bg-avara-subtle"
                  >
                    <Copy className="h-3 w-3" />
                    Salin
                  </button>
                </div>
              )}
              {verifyInfo && (
                <div className="rounded-inner border border-[#ABEFC6] bg-[#ECFDF3] p-3 text-xs text-avara-sage">
                  Terverifikasi: <strong>{verifyInfo.issuedFor.fullName}</strong> berhak mengambil
                  paket Unit <strong>{verifyInfo.unitCode}</strong> ({verifyInfo.recipientName}).
                </div>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy || !pickupPkgId || !pickupToken.trim()}
                  onClick={() => void handleVerifyPickup()}
                  className="h-10 flex-1 rounded-inner border border-avara-navy bg-white px-4 font-semibold text-avara-navy transition hover:bg-avara-canvas disabled:opacity-50"
                >
                  1. Cek Validitas QR
                </button>
                <button
                  type="button"
                  disabled={busy || !pickupPkgId || !pickupToken.trim()}
                  onClick={() => void handleConfirmPickup()}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-inner bg-avara-sage px-4 font-semibold text-white transition hover:opacity-95 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  2. Konfirmasi Serah Terima
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Package Log Table */}
      <section className="avara-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-avara-border px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-avara-gold-bg text-avara-gold">
              <Package className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-avara-navy">Riwayat Paket Masuk &amp; Keluar</h2>
              <p className="text-xs text-avara-muted">
                Mencatat petugas penerima, status QR pickup, dan riwayat serah terima terverifikasi.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void pkgsQuery.refetch()}
            className="inline-flex h-9 items-center gap-1.5 rounded-inner border border-avara-border bg-white px-3 text-xs font-semibold text-avara-navy hover:bg-avara-subtle"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Segarkan
          </button>
        </div>

        <div tabIndex={0} role="region" aria-label="Tabel paket masuk dan keluar" className="avara-table-region">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-avara-border bg-avara-subtle/80 text-[11px] uppercase tracking-wider text-avara-muted">
              <tr>
                <th className="px-6 py-3 font-semibold">Unit</th>
                <th className="px-6 py-3 font-semibold">Penerima</th>
                <th className="px-6 py-3 font-semibold">Kurir / Resi</th>
                <th className="px-6 py-3 font-semibold">Diterima (WIB)</th>
                <th className="px-6 py-3 font-semibold">Status</th>
                <th className="px-6 py-3 font-semibold">Serah Terima</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-avara-border/70 text-xs">
              {packages.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-10 text-center text-sm text-avara-muted">
                    Belum ada paket tercatat.
                  </td>
                </tr>
              ) : (
                packages.map((p) => (
                  <tr key={p.id} className="hover:bg-avara-canvas/70">
                    <td className="px-6 py-3.5 font-mono font-bold text-avara-navy">
                      Unit {p.unit.unitCode}
                    </td>
                    <td className="px-6 py-3.5 font-semibold text-avara-ink">{p.recipientName}</td>
                    <td className="px-6 py-3.5 text-avara-ink">
                      <div className="font-medium">{p.courier}</div>
                      {p.trackingNumber && (
                        <div className="font-mono text-[11px] text-avara-muted">{p.trackingNumber}</div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-6 py-3.5 font-mono text-avara-muted">
                      {formatJakartaDateTime(p.receivedAt)}
                    </td>
                    <td className="px-6 py-3.5">
                      <StatusBadge label={p.status} tone={pkgTone(p.status)} />
                    </td>
                    <td className="px-6 py-3.5 text-avara-muted">
                      {p.pickedUpAt
                        ? `${p.handedOverBy?.fullName ?? '—'} → ${p.pickedUpBy?.fullName ?? '—'} (${formatJakartaDateTime(p.pickedUpAt)})`
                        : `Diterima oleh ${p.receivedBy.fullName}`}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
