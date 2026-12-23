'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LogIn, LogOut, QrCode, RefreshCw, ShieldX, Users } from 'lucide-react';
import { useState } from 'react';
import { apiRequest, formatJakartaDateTime } from '@/lib/api';
import type { CurrentStaffUser } from './app-shell';
import { StatusBadge, type BadgeTone } from './status-badge';
import { useToast } from './toast-provider';

interface VisitorRow {
  id: string;
  visitorName: string;
  visitorContact: string;
  visitorType: string;
  startsAt: string;
  endsAt: string;
  maxUses: number;
  usedCount: number;
  status: string;
  unit: { id: string; unitCode: string };
  host: { id: string; fullName: string };
  events: Array<{ id: string; eventType: string; reasonCode: string; occurredAt: string }>;
}

function invTone(status: string): BadgeTone {
  if (status === 'ACTIVE') return 'info';
  if (status === 'USED') return 'success';
  if (status === 'CANCELLED' || status === 'REJECTED') return 'danger';
  return 'neutral';
}

export function VisitorsPanel({ user }: { user: CurrentStaffUser }) {
  const qc = useQueryClient();
  const { notify } = useToast();
  const canVerify = user.permissions.includes('visitors:verify');

  const [token, setToken] = useState('');
  const [accessPointId, setAccessPointId] = useState('');
  const [busy, setBusy] = useState(false);

  const invQuery = useQuery({
    queryKey: ['visitors-invitations'],
    queryFn: () => apiRequest<VisitorRow[]>('/visitors/invitations'),
  });

  const apQuery = useQuery({
    queryKey: ['access-points-visitors'],
    queryFn: () => apiRequest<Array<{ id: string; code: string; name: string }>>('/access/points'),
    enabled: canVerify,
  });

  async function handleValidate(e: React.FormEvent) {
    e.preventDefault();
    if (!token.trim() || !accessPointId) return;
    setBusy(true);
    try {
      const res = await apiRequest<{
        decision: string;
        visitorName: string;
        unitCode: string;
        usedCount: number;
        maxUses: number;
      }>('/visitors/validate', {
        method: 'POST',
        body: JSON.stringify({ token: token.trim(), accessPointId }),
      });
      setToken('');
      notify(
        `GRANTED: Tamu ${res.visitorName} (Unit ${res.unitCode}) terverifikasi (${res.usedCount}/${res.maxUses}).`,
        'success',
      );
      await qc.invalidateQueries({ queryKey: ['visitors-invitations'] });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'QR Visitor ditolak.', 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function handlePresence(id: string, kind: 'check-in' | 'check-out') {
    setBusy(true);
    try {
      await apiRequest(`/visitors/${id}/${kind}`, { method: 'POST', body: '{}' });
      notify(`Event ${kind.toUpperCase()} tercatat pada log kunjungan.`, 'success');
      await qc.invalidateQueries({ queryKey: ['visitors-invitations'] });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mencatat event.', 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel(id: string) {
    setBusy(true);
    try {
      await apiRequest(`/visitors/invitations/${id}/cancel`, { method: 'POST', body: '{}' });
      notify('Undangan tamu dibatalkan dan token QR dicabut instan.', 'info');
      await qc.invalidateQueries({ queryKey: ['visitors-invitations'] });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal membatalkan.', 'danger');
    } finally {
      setBusy(false);
    }
  }

  const invitations = invQuery.data ?? [];
  const activeCount = invitations.filter((i) => i.status === 'ACTIVE').length;
  const usedCount = invitations.filter((i) => i.status === 'USED').length;

  return (
    <div className="space-y-6">
      {/* Visitor Activity Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="avara-surface flex items-center justify-between p-5">
          <div>
            <div className="text-xs font-semibold text-avara-muted">Total Undangan</div>
            <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-avara-navy">
              {invitations.length}
            </div>
          </div>
          <StatusBadge label="ALL PASSES" tone="gold" />
        </div>
        <div className="avara-surface flex items-center justify-between p-5">
          <div>
            <div className="text-xs font-semibold text-avara-muted">QR Tamu Aktif</div>
            <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-avara-navy">
              {activeCount}
            </div>
          </div>
          <StatusBadge label="ACTIVE" tone="info" />
        </div>
        <div className="avara-surface flex items-center justify-between p-5">
          <div>
            <div className="text-xs font-semibold text-avara-muted">Terverifikasi Masuk</div>
            <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-avara-navy">
              {usedCount}
            </div>
          </div>
          <StatusBadge label="USED" tone="success" />
        </div>
      </div>

      {/* Security Area-Enforced QR Validator */}
      {canVerify && (
        <form onSubmit={handleValidate} className="avara-surface space-y-4 p-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-avara-navy text-avara-gold-accent">
              <QrCode className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-avara-navy">
                Security Visitor QR Validator (Area Enforcement)
              </h2>
              <p className="text-xs text-avara-muted">
                Akses masuk Lobby tidak otomatis membuka pintu unit. Pilih titik akses untuk validasi izin area eksplisit.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <select
              required
              value={accessPointId}
              onChange={(e) => setAccessPointId(e.target.value)}
              className="avara-input h-10 px-3 text-xs"
            >
              <option value="">Pilih Titik Akses / Pintu...</option>
              {(apQuery.data ?? []).map((ap) => (
                <option key={ap.id} value={ap.id}>
                  {ap.code} — {ap.name}
                </option>
              ))}
            </select>
            <input
              required
              placeholder="Token QR Tamu (avv_...)"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className="avara-input h-10 px-3.5 font-mono text-xs"
            />
            <button
              type="submit"
              disabled={busy}
              className="h-10 rounded-inner bg-avara-navy px-4 text-xs font-semibold text-white transition hover:bg-avara-navy-hover disabled:opacity-50"
            >
              Validasi QR Tamu
            </button>
          </div>
        </form>
      )}

      {/* Visitor Table */}
      <section className="avara-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-avara-border px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-avara-gold-bg text-avara-gold">
              <Users className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-avara-navy">Undangan &amp; Log Kunjungan Tamu</h2>
              <p className="text-xs text-avara-muted">
                Guest, Family Visitor, Housekeeping, Maintenance, dan Delivery dengan kuota dan masa berlaku.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void invQuery.refetch()}
            className="inline-flex h-9 items-center gap-1.5 rounded-inner border border-avara-border bg-white px-3 text-xs font-semibold text-avara-navy hover:bg-avara-subtle"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Segarkan
          </button>
        </div>

        <div tabIndex={0} role="region" aria-label="Tabel undangan pengunjung" className="avara-table-region">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-avara-border bg-avara-subtle/80 text-[11px] uppercase tracking-wider text-avara-muted">
              <tr>
                <th className="px-6 py-3 font-semibold">Tamu</th>
                <th className="px-6 py-3 font-semibold">Unit / Host</th>
                <th className="px-6 py-3 font-semibold">Jenis</th>
                <th className="px-6 py-3 font-semibold">Masa Berlaku (WIB)</th>
                <th className="px-6 py-3 font-semibold">Kuota</th>
                <th className="px-6 py-3 font-semibold">Status</th>
                <th className="px-6 py-3 font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-avara-border/70 text-xs">
              {invitations.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-10 text-center text-sm text-avara-muted">
                    Belum ada undangan tamu tercatat.
                  </td>
                </tr>
              ) : (
                invitations.map((inv) => (
                  <tr key={inv.id} className="hover:bg-avara-canvas/70">
                    <td className="px-6 py-3.5">
                      <div className="font-bold text-avara-ink">{inv.visitorName}</div>
                      <div className="font-mono text-[11px] text-avara-muted">{inv.visitorContact}</div>
                    </td>
                    <td className="px-6 py-3.5">
                      <span className="font-mono font-bold text-avara-navy">Unit {inv.unit.unitCode}</span>
                      <div className="text-[11px] text-avara-muted">{inv.host.fullName}</div>
                    </td>
                    <td className="px-6 py-3.5">
                      <StatusBadge label={inv.visitorType} tone="neutral" />
                    </td>
                    <td className="whitespace-nowrap px-6 py-3.5 font-mono text-[11px] text-avara-muted">
                      <div>{formatJakartaDateTime(inv.startsAt)}</div>
                      <div>s/d {formatJakartaDateTime(inv.endsAt)}</div>
                    </td>
                    <td className="px-6 py-3.5 font-mono font-semibold tabular-nums text-avara-navy">
                      {inv.usedCount}/{inv.maxUses}
                    </td>
                    <td className="px-6 py-3.5">
                      <StatusBadge label={inv.status} tone={invTone(inv.status)} />
                    </td>
                    <td className="px-6 py-3.5">
                      <div className="flex flex-wrap gap-1.5">
                        {canVerify && inv.status !== 'CANCELLED' && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handlePresence(inv.id, 'check-in')}
                              className="inline-flex items-center gap-1 rounded-lg border border-avara-border bg-white px-2.5 py-1 font-semibold text-avara-navy hover:bg-avara-subtle"
                            >
                              <LogIn className="h-3 w-3" /> In
                            </button>
                            <button
                              type="button"
                              onClick={() => void handlePresence(inv.id, 'check-out')}
                              className="inline-flex items-center gap-1 rounded-lg border border-avara-border bg-white px-2.5 py-1 font-semibold text-avara-navy hover:bg-avara-subtle"
                            >
                              <LogOut className="h-3 w-3" /> Out
                            </button>
                          </>
                        )}
                        {inv.status === 'ACTIVE' && (
                          <button
                            type="button"
                            onClick={() => void handleCancel(inv.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#FBCAC5] bg-[#FEF3F2] px-2.5 py-1 font-semibold text-avara-coral hover:bg-red-100"
                          >
                            <ShieldX className="h-3 w-3" /> Batal
                          </button>
                        )}
                      </div>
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
