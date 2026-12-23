'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, Plus, Receipt, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { useState } from 'react';
import { apiRequest, formatJakartaDateTime } from '@/lib/api';
import type { CurrentStaffUser } from './app-shell';
import { StatusBadge, type BadgeTone } from './status-badge';

interface InvoiceRow {
  id: string;
  invoiceNumber: string;
  billingPeriod: string;
  dueDate: string;
  totalAmountIdr: number;
  paidAmountIdr: number;
  remainingAmountIdr: number;
  status: string;
  notes: string | null;
  unit: { id: string; unitCode: string };
  billedUser: { id: string; fullName: string; email: string };
  items: Array<{ id: string; itemType: string; description: string; quantity: number; unitPriceIdr: number; amountIdr: number }>;
  payments: Array<{
    id: string;
    method: string;
    provider: string;
    providerReference: string;
    amountIdr: number;
    status: string;
    paidAt: string | null;
    createdAt: string;
  }>;
}

interface WebhookLogRow {
  id: string;
  provider: string;
  eventId: string;
  providerReference: string | null;
  signatureValid: boolean;
  httpStatus: number;
  processingStatus: string;
  receivedAt: string;
}

function invTone(status: string): BadgeTone {
  if (status === 'PAID') return 'success';
  if (status === 'PARTIALLY_PAID') return 'info';
  if (status === 'OVERDUE' || status === 'VOID') return 'danger';
  return 'warning';
}

function formatIdr(v: number) {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(v);
}

export function BillingPanel({ user }: { user: CurrentStaffUser }) {
  const qc = useQueryClient();
  const canManage = user.permissions.includes('billing:manage');
  const [selectedInvoice, setSelectedInvoice] = useState<InvoiceRow | null>(null);
  const [payModalInv, setPayModalInv] = useState<InvoiceRow | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payRef, setPayRef] = useState('');
  const [payMethod, setPayMethod] = useState<'MANUAL_BANK_TRANSFER' | 'MANUAL_CASH'>('MANUAL_BANK_TRANSFER');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const invoicesQuery = useQuery({
    queryKey: ['billing-invoices'],
    queryFn: () => apiRequest<InvoiceRow[]>('/billing/invoices'),
  });

  const webhooksQuery = useQuery({
    queryKey: ['billing-webhook-logs'],
    queryFn: () => apiRequest<WebhookLogRow[]>('/billing/webhook-logs'),
    enabled: canManage,
  });

  async function handleRecordManualPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payModalInv) return;
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest('/billing/payments', {
        method: 'POST',
        body: JSON.stringify({
          invoiceId: payModalInv.id,
          method: payMethod,
          amountIdr: Number(payAmount),
          providerReference: payRef.trim(),
          notes: `Dicatat manual oleh ${user.fullName}`,
        }),
      });
      setPayModalInv(null);
      setPayRef('');
      setFeedback({ type: 'ok', text: 'Pembayaran manual berhasil dicatat dan saldo tagihan diperbarui.' });
      await qc.invalidateQueries({ queryKey: ['billing-invoices'] });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal mencatat pembayaran.' });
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

      {/* Invoices Table */}
      <section className="rounded-xl border border-avara-border bg-white">
        <div className="flex items-center justify-between border-b border-avara-border px-5 py-4">
          <div className="flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-avara-navy" />
            <div>
              <h2 className="text-sm font-semibold text-avara-navy">Tagihan Multi-Item &amp; Pembayaran</h2>
              <p className="text-xs text-gray-500">
                Mendukung pencatatan pembayaran manual, checkout sandbox, dan callback webhook terverifikasi HMAC-SHA256 + idempotency.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              void invoicesQuery.refetch();
              void webhooksQuery.refetch();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-avara-border px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-avara-subtle"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Segarkan
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-avara-border bg-avara-subtle uppercase text-gray-600">
              <tr>
                <th className="px-5 py-3 font-semibold">No. Invoice</th>
                <th className="px-5 py-3 font-semibold">Unit / Tertagih</th>
                <th className="px-5 py-3 font-semibold">Periode / Jatuh Tempo</th>
                <th className="px-5 py-3 font-semibold">Total</th>
                <th className="px-5 py-3 font-semibold">Terbayar / Sisa</th>
                <th className="px-5 py-3 font-semibold">Status</th>
                <th className="px-5 py-3 font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-avara-border">
              {(invoicesQuery.data ?? []).map((inv) => (
                <tr key={inv.id} className="hover:bg-avara-canvas">
                  <td className="px-5 py-3 font-mono font-semibold text-avara-navy">{inv.invoiceNumber}</td>
                  <td className="px-5 py-3">
                    <span className="font-mono font-semibold">Unit {inv.unit.unitCode}</span>
                    <div className="text-[11px] text-gray-500">{inv.billedUser.fullName}</div>
                  </td>
                  <td className="px-5 py-3 font-mono text-[11px] text-gray-700">
                    <div>{inv.billingPeriod}</div>
                    <div className="text-gray-500">{formatJakartaDateTime(inv.dueDate)}</div>
                  </td>
                  <td className="px-5 py-3 font-mono font-semibold tabular-nums text-gray-900">
                    {formatIdr(inv.totalAmountIdr)}
                  </td>
                  <td className="px-5 py-3 font-mono tabular-nums">
                    <div className="text-[#067647]">{formatIdr(inv.paidAmountIdr)}</div>
                    <div className="text-[11px] text-gray-500">Sisa: {formatIdr(inv.remainingAmountIdr)}</div>
                  </td>
                  <td className="px-5 py-3">
                    <StatusBadge label={inv.status} tone={invTone(inv.status)} />
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedInvoice(inv)}
                        className="rounded border border-avara-border px-2.5 py-1 font-medium text-avara-navy hover:bg-avara-subtle"
                      >
                        Rincian
                      </button>
                      {canManage && inv.remainingAmountIdr > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setPayModalInv(inv);
                            setPayAmount(inv.remainingAmountIdr);
                            setPayRef(`MAN-${Date.now()}`);
                          }}
                          className="inline-flex items-center gap-1 rounded bg-avara-navy px-2.5 py-1 font-medium text-white"
                        >
                          <Plus className="h-3 w-3" /> Bayar Manual
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Webhook HMAC & Idempotency Audit Logs */}
      {canManage && (
        <section className="rounded-xl border border-avara-border bg-white">
          <div className="flex items-center gap-2 border-b border-avara-border px-5 py-4">
            <ShieldCheck className="h-5 w-5 text-[#067647]" />
            <div>
              <h2 className="text-sm font-semibold text-avara-navy">Payment Webhook Audit Log (HMAC + Idempotency)</h2>
              <p className="text-xs text-gray-500">Mencatat seluruh callback payment gateway yang valid, duplikat (diabaikan), maupun ditolak signature-nya.</p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-avara-border bg-avara-subtle uppercase text-gray-600">
                <tr>
                  <th className="px-5 py-3 font-semibold">Waktu (WIB)</th>
                  <th className="px-5 py-3 font-semibold">Provider / Event ID</th>
                  <th className="px-5 py-3 font-semibold">Referensi</th>
                  <th className="px-5 py-3 font-semibold">HMAC Valid</th>
                  <th className="px-5 py-3 font-semibold">Status Proses</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-avara-border">
                {(webhooksQuery.data ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-6 text-center text-gray-500">
                      Belum ada webhook callback masuk.
                    </td>
                  </tr>
                ) : (
                  (webhooksQuery.data ?? []).map((w) => (
                    <tr key={w.id} className="hover:bg-avara-canvas">
                      <td className="px-5 py-3 font-mono text-gray-600">{formatJakartaDateTime(w.receivedAt)}</td>
                      <td className="px-5 py-3 font-mono text-avara-navy">
                        {w.provider} · {w.eventId}
                      </td>
                      <td className="px-5 py-3 font-mono text-gray-700">{w.providerReference ?? '-'}</td>
                      <td className="px-5 py-3">
                        <StatusBadge label={w.signatureValid ? 'VALID' : 'INVALID'} tone={w.signatureValid ? 'success' : 'danger'} />
                      </td>
                      <td className="px-5 py-3">
                        <StatusBadge
                          label={w.processingStatus}
                          tone={
                            w.processingStatus === 'PROCESSED'
                              ? 'success'
                              : w.processingStatus === 'DUPLICATE_IGNORED'
                                ? 'warning'
                                : 'danger'
                          }
                        />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Invoice Detail Drawer */}
      {selectedInvoice && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-black/30"
          onClick={() => setSelectedInvoice(null)}
        >
          <div
            className="flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-avara-border bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-avara-border pb-4">
              <div className="flex items-center gap-2">
                <Receipt className="h-4 w-4 text-avara-navy" />
                <span className="font-mono text-sm font-semibold text-avara-navy">
                  {selectedInvoice.invoiceNumber}
                </span>
              </div>
              <button type="button" onClick={() => setSelectedInvoice(null)}><X className="h-4 w-4" /></button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div>
                <div className="font-semibold text-avara-navy">Komponen Tagihan ({selectedInvoice.items.length} item)</div>
                <div className="mt-2 divide-y divide-avara-border rounded-lg border border-avara-border">
                  {selectedInvoice.items.map((it) => (
                    <div key={it.id} className="flex justify-between p-2.5">
                      <div>
                        <div className="font-medium text-gray-900">{it.description}</div>
                        <div className="text-[11px] text-gray-500">{it.itemType} · qty {it.quantity}</div>
                      </div>
                      <div className="font-mono font-semibold tabular-nums">{formatIdr(it.amountIdr)}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="font-semibold text-avara-navy">Riwayat Pembayaran</div>
                {selectedInvoice.payments.length === 0 ? (
                  <p className="mt-1 text-gray-500">Belum ada pembayaran tercatat.</p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {selectedInvoice.payments.map((p) => (
                      <div key={p.id} className="rounded-lg bg-avara-canvas p-2.5">
                        <div className="flex justify-between font-semibold">
                          <span className="font-mono">{formatIdr(p.amountIdr)}</span>
                          <StatusBadge label={p.status} tone={p.status === 'CONFIRMED' ? 'success' : 'warning'} />
                        </div>
                        <div className="mt-1 font-mono text-[11px] text-gray-600">
                          {p.method} · Ref: {p.providerReference}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manual Payment Modal */}
      {payModalInv && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/35 p-4"
          onClick={() => setPayModalInv(null)}
        >
          <form
            onSubmit={handleRecordManualPayment}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-3 rounded-xl border border-avara-border bg-white p-6 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-avara-navy">Catat Pembayaran Manual</h3>
              <button type="button" onClick={() => setPayModalInv(null)}><X className="h-4 w-4" /></button>
            </div>
            <div className="rounded bg-avara-subtle p-2.5 font-mono">
              {payModalInv.invoiceNumber} · Sisa: {formatIdr(payModalInv.remainingAmountIdr)}
            </div>
            <select
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value as 'MANUAL_BANK_TRANSFER' | 'MANUAL_CASH')}
              className="w-full rounded-lg border border-avara-border px-3 py-2"
            >
              <option value="MANUAL_BANK_TRANSFER">Transfer Bank Manual</option>
              <option value="MANUAL_CASH">Tunai di Kasir Pengelola</option>
            </select>
            <input
              type="number"
              required
              min={1}
              value={payAmount}
              onChange={(e) => setPayAmount(Number(e.target.value))}
              className="w-full rounded-lg border border-avara-border px-3 py-2 font-mono"
            />
            <input
              required
              minLength={4}
              placeholder="Nomor referensi bukti transfer (unik)"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              className="w-full rounded-lg border border-avara-border px-3 py-2 font-mono"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayModalInv(null)} className="rounded-lg border border-avara-border px-3 py-2">
                Batal
              </button>
              <button type="submit" disabled={busy} className="rounded-lg bg-avara-navy px-4 py-2 font-medium text-white">
                Konfirmasi Pembayaran
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
