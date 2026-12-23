'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LogIn, LogOut, QrCode, RefreshCw, ShieldX, Users } from 'lucide-react';
import { useState } from 'react';
import { apiRequest, formatJakartaDateTime } from '@/lib/api';
import type { CurrentStaffUser } from './app-shell';
import { StatusBadge, type BadgeTone } from './status-badge';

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
  const canVerify = user.permissions.includes('visitors:verify');
  const [token, setToken] = useState('');
  const [accessPointId, setAccessPointId] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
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
    setFeedback(null);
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
      setFeedback({
        type: 'ok',
        text: `GRANTED: Tamu ${res.visitorName} (Unit ${res.unitCode}) terverifikasi (${res.usedCount}/${res.maxUses}).`,
      });
      await qc.invalidateQueries({ queryKey: ['visitors-invitations'] });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'QR Visitor ditolak.' });
    } finally {
      setBusy(false);
    }
  }

  async function handlePresence(id: string, kind: 'check-in' | 'check-out') {
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest(`/visitors/${id}/${kind}`, { method: 'POST', body: '{}' });
      setFeedback({ type: 'ok', text: `Event ${kind.toUpperCase()} tercatat.` });
      await qc.invalidateQueries({ queryKey: ['visitors-invitations'] });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal mencatat event.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel(id: string) {
    setBusy(true);
    try {
      await apiRequest(`/visitors/invitations/${id}/cancel`, { method: 'POST', body: '{}' });
      setFeedback({ type: 'ok', text: 'Undangan tamu dibatalkan dan token QR dicabut instan.' });
      await qc.invalidateQueries({ queryKey: ['visitors-invitations'] });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membatalkan.' });
    } finally {
      setBusy(false);
    }
  }

  const invitations = invQuery.data ?? [];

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

      {canVerify && (
        <form onSubmit={handleValidate} className="space-y-3 rounded-xl border border-avara-border bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-avara-navy">
            <QrCode className="h-4 w-4" />
            Security Visitor QR Validator (Area Enforcement FR-TMP-003)
          </div>
          <p className="text-xs text-gray-500">
            Akses masuk Lobby TIDAK otomatis membuka pintu Unit. Pilih titik pintu yang dipindai untuk memverifikasi izin area eksplisit.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <select
              required
              value={accessPointId}
              onChange={(e) => setAccessPointId(e.target.value)}
              className="rounded-lg border border-avara-border px-3 py-2 text-xs"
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
              className="rounded-lg border border-avara-border px-3 py-2 font-mono text-xs"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-avara-navy px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
            >
              Validasi QR Tamu
            </button>
          </div>
        </form>
      )}

      <section className="rounded-xl border border-avara-border bg-white">
        <div className="flex items-center justify-between border-b border-avara-border px-5 py-4">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-avara-navy" />
            <div>
              <h2 className="text-sm font-semibold text-avara-navy">Undangan &amp; Log Kunjungan Tamu</h2>
              <p className="text-xs text-gray-500">Mendukung Guest, Family Visitor, Housekeeping, Maintenance, dan Delivery.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void invQuery.refetch()}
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
                <th className="px-5 py-3 font-semibold">Tamu</th>
                <th className="px-5 py-3 font-semibold">Unit / Host</th>
                <th className="px-5 py-3 font-semibold">Jenis</th>
                <th className="px-5 py-3 font-semibold">Jadwal (WIB)</th>
                <th className="px-5 py-3 font-semibold">Kuota</th>
                <th className="px-5 py-3 font-semibold">Status</th>
                <th className="px-5 py-3 font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-avara-border text-xs">
              {invitations.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-gray-500">
                    Belum ada undangan tamu tercatat.
                  </td>
                </tr>
              ) : (
                invitations.map((inv) => (
                  <tr key={inv.id} className="hover:bg-avara-canvas">
                    <td className="px-5 py-3">
                      <div className="font-semibold text-gray-900">{inv.visitorName}</div>
                      <div className="font-mono text-[11px] text-gray-500">{inv.visitorContact}</div>
                    </td>
                    <td className="px-5 py-3">
                      <span className="font-mono font-semibold text-avara-navy">Unit {inv.unit.unitCode}</span>
                      <div className="text-[11px] text-gray-500">{inv.host.fullName}</div>
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge label={inv.visitorType} tone="neutral" />
                    </td>
                    <td className="px-5 py-3 font-mono text-[11px] text-gray-600">
                      <div>{formatJakartaDateTime(inv.startsAt)}</div>
                      <div>s/d {formatJakartaDateTime(inv.endsAt)}</div>
                    </td>
                    <td className="px-5 py-3 font-mono tabular-nums">
                      {inv.usedCount}/{inv.maxUses}
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge label={inv.status} tone={invTone(inv.status)} />
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {canVerify && inv.status !== 'CANCELLED' && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handlePresence(inv.id, 'check-in')}
                              className="inline-flex items-center gap-1 rounded border border-avara-border px-2 py-1 hover:bg-avara-subtle"
                            >
                              <LogIn className="h-3 w-3" /> In
                            </button>
                            <button
                              type="button"
                              onClick={() => void handlePresence(inv.id, 'check-out')}
                              className="inline-flex items-center gap-1 rounded border border-avara-border px-2 py-1 hover:bg-avara-subtle"
                            >
                              <LogOut className="h-3 w-3" /> Out
                            </button>
                          </>
                        )}
                        {inv.status === 'ACTIVE' && (
                          <button
                            type="button"
                            onClick={() => void handleCancel(inv.id)}
                            className="inline-flex items-center gap-1 rounded border border-[#FECDCA] px-2 py-1 text-[#B42318] hover:bg-[#FEF3F2]"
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
