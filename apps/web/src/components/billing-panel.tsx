'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { apiRequest, formatJakartaDateTime } from '@/lib/api';
import type { CurrentStaffUser } from './app-shell';
import { AvaraDialog } from './avara-dialog';
import { StatusBadge, type BadgeTone } from './status-badge';
import { useToast } from './toast-provider';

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
  items: Array<{
    id: string;
    itemType: string;
    description: string;
    quantity: number;
    unitPriceIdr: number;
    amountIdr: number;
  }>;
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
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(v);
}

export function BillingPanel({ user }: { user: CurrentStaffUser }) {
  const qc = useQueryClient();
  const { notify } = useToast();
  const canManage = user.permissions.includes('billing:manage');

  const [selectedInvoice, setSelectedInvoice] = useState<InvoiceRow | null>(null);
  const [payModalInv, setPayModalInv] = useState<InvoiceRow | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payRef, setPayRef] = useState('');
  const [payMethod, setPayMethod] = useState<'MANUAL_BANK_TRANSFER' | 'MANUAL_CASH'>(
    'MANUAL_BANK_TRANSFER',
  );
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
      notify('Pembayaran manual berhasil dicatat dan saldo tagihan diperbarui.', 'success');
      await qc.invalidateQueries({ queryKey: ['billing-invoices'] });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mencatat pembayaran.', 'danger');
    } finally {
      setBusy(false);
    }
  }

  const invoices = invoicesQuery.data ?? [];
  const totalBilled = invoices.reduce((s, i) => s + i.totalAmountIdr, 0);
  const totalPaid = invoices.reduce((s, i) => s + i.paidAmountIdr, 0);
  const totalOutstanding = invoices.reduce((s, i) => s + i.remainingAmountIdr, 0);

  return (
    <div className="space-y-6">
      {/* Financial Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="avara-surface p-5">
          <div className="text-xs font-semibold text-avara-muted">Total Tagihan Terbit</div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-avara-navy">
            {formatIdr(totalBilled)}
          </div>
          <div className="mt-1 text-[11px] text-avara-muted">{invoices.length} invoice dalam scope</div>
        </div>
        <div className="avara-surface p-5">
          <div className="text-xs font-semibold text-avara-muted">Total Terbayar</div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-avara-sage">
            {formatIdr(totalPaid)}
          </div>
          <div className="mt-1 text-[11px] text-avara-muted">Pembayaran terkonfirmasi</div>
        </div>
        <div className="avara-surface p-5">
          <div className="text-xs font-semibold text-avara-muted">Sisa Piutang</div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-avara-gold">
            {formatIdr(totalOutstanding)}
          </div>
          <div className="mt-1 text-[11px] text-avara-muted">Menunggu pelunasan</div>
        </div>
      </div>

      {/* Invoices Table */}
      <section className="avara-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-avara-border px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-avara-gold-bg text-avara-gold">
              <CreditCard className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-avara-navy">Tagihan Multi-Item &amp; Pembayaran</h2>
              <p className="text-xs text-avara-muted">
                Mendukung pembayaran manual, checkout sandbox, dan callback webhook HMAC-SHA256 + idempotency.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              void invoicesQuery.refetch();
              void webhooksQuery.refetch();
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-inner border border-avara-border bg-white px-3 text-xs font-semibold text-avara-navy hover:bg-avara-subtle"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Segarkan
          </button>
        </div>

        <div tabIndex={0} role="region" aria-label="Tabel tagihan dan pembayaran" className="avara-table-region">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-avara-border bg-avara-subtle/80 text-[11px] uppercase tracking-wider text-avara-muted">
              <tr>
                <th className="px-6 py-3 font-semibold">No. Invoice</th>
                <th className="px-6 py-3 font-semibold">Unit / Tertagih</th>
                <th className="px-6 py-3 font-semibold">Periode / Jatuh Tempo</th>
                <th className="px-6 py-3 font-semibold">Total</th>
                <th className="px-6 py-3 font-semibold">Terbayar / Sisa</th>
                <th className="px-6 py-3 font-semibold">Status</th>
                <th className="px-6 py-3 font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-avara-border/70">
              {invoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-avara-canvas/70">
                  <td className="px-6 py-3.5 font-mono font-bold text-avara-navy">
                    {inv.invoiceNumber}
                  </td>
                  <td className="px-6 py-3.5">
                    <span className="font-mono font-bold text-avara-navy">Unit {inv.unit.unitCode}</span>
                    <div className="text-[11px] text-avara-muted">{inv.billedUser.fullName}</div>
                  </td>
                  <td className="whitespace-nowrap px-6 py-3.5 font-mono text-[11px] text-avara-ink">
                    <div>{inv.billingPeriod}</div>
                    <div className="text-avara-muted">{formatJakartaDateTime(inv.dueDate)}</div>
                  </td>
                  <td className="px-6 py-3.5 font-mono font-bold tabular-nums text-avara-ink">
                    {formatIdr(inv.totalAmountIdr)}
                  </td>
                  <td className="px-6 py-3.5 font-mono tabular-nums">
                    <div className="font-semibold text-avara-sage">{formatIdr(inv.paidAmountIdr)}</div>
                    <div className="text-[11px] text-avara-muted">
                      Sisa: {formatIdr(inv.remainingAmountIdr)}
                    </div>
                  </td>
                  <td className="px-6 py-3.5">
                    <StatusBadge label={inv.status} tone={invTone(inv.status)} />
                  </td>
                  <td className="px-6 py-3.5">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedInvoice(inv)}
                        className="rounded-lg border border-avara-border bg-white px-3 py-1.5 font-semibold text-avara-navy hover:bg-avara-subtle"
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
                          className="inline-flex items-center gap-1 rounded-lg bg-avara-navy px-3 py-1.5 font-semibold text-white hover:bg-avara-navy-hover"
                        >
                          <Plus className="h-3 w-3" /> Bayar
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
        <section className="avara-surface overflow-hidden">
          <div className="flex items-center gap-3 border-b border-avara-border px-6 py-4">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#ECFDF3] text-avara-sage">
              <ShieldCheck className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-avara-navy">
                Payment Webhook Audit Log (HMAC-SHA256 + Idempotency)
              </h2>
              <p className="text-xs text-avara-muted">
                Mencatat seluruh callback payment gateway yang valid, duplikat (diabaikan), maupun ditolak signature-nya.
              </p>
            </div>
          </div>

          <div tabIndex={0} role="region" aria-label="Tabel audit webhook pembayaran" className="avara-table-region">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-avara-border bg-avara-subtle/80 text-[11px] uppercase tracking-wider text-avara-muted">
                <tr>
                  <th className="px-6 py-3 font-semibold">Waktu (WIB)</th>
                  <th className="px-6 py-3 font-semibold">Provider / Event ID</th>
                  <th className="px-6 py-3 font-semibold">Referensi</th>
                  <th className="px-6 py-3 font-semibold">HMAC Valid</th>
                  <th className="px-6 py-3 font-semibold">Status Proses</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-avara-border/70">
                {(webhooksQuery.data ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-8 text-center text-sm text-avara-muted">
                      Belum ada webhook callback masuk.
                    </td>
                  </tr>
                ) : (
                  (webhooksQuery.data ?? []).map((w) => (
                    <tr key={w.id} className="hover:bg-avara-canvas/70">
                      <td className="whitespace-nowrap px-6 py-3.5 font-mono text-avara-muted">
                        {formatJakartaDateTime(w.receivedAt)}
                      </td>
                      <td className="px-6 py-3.5 font-mono font-semibold text-avara-navy">
                        {w.provider} · {w.eventId}
                      </td>
                      <td className="px-6 py-3.5 font-mono text-avara-ink">
                        {w.providerReference ?? '—'}
                      </td>
                      <td className="px-6 py-3.5">
                        <StatusBadge
                          label={w.signatureValid ? 'VALID' : 'INVALID'}
                          tone={w.signatureValid ? 'success' : 'danger'}
                        />
                      </td>
                      <td className="px-6 py-3.5">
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
      <AvaraDialog
        open={Boolean(selectedInvoice)}
        onClose={() => setSelectedInvoice(null)}
        variant="drawer"
        maxWidthClass="max-w-md"
        title={selectedInvoice ? selectedInvoice.invoiceNumber : 'Rincian Invoice'}
        subtitle={
          selectedInvoice
            ? `Unit ${selectedInvoice.unit.unitCode} · ${selectedInvoice.billedUser.fullName}`
            : undefined
        }
      >
        {selectedInvoice && (
          <div className="space-y-5 text-xs">
            <div className="flex items-center justify-between rounded-inner border border-avara-border bg-avara-canvas p-4">
              <div>
                <div className="text-[11px] text-avara-muted">Total Tagihan</div>
                <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-avara-navy">
                  {formatIdr(selectedInvoice.totalAmountIdr)}
                </div>
              </div>
              <StatusBadge label={selectedInvoice.status} tone={invTone(selectedInvoice.status)} />
            </div>

            <div>
              <div className="font-bold uppercase tracking-wider text-avara-muted">
                Komponen Tagihan ({selectedInvoice.items.length} item)
              </div>
              <div className="mt-2 divide-y divide-avara-border rounded-inner border border-avara-border bg-white">
                {selectedInvoice.items.map((it) => (
                  <div key={it.id} className="flex items-center justify-between p-3">
                    <div>
                      <div className="font-semibold text-avara-ink">{it.description}</div>
                      <div className="text-[11px] text-avara-muted">
                        {it.itemType} · qty {it.quantity}
                      </div>
                    </div>
                    <div className="font-mono font-bold tabular-nums text-avara-navy">
                      {formatIdr(it.amountIdr)}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="font-bold uppercase tracking-wider text-avara-muted">
                Riwayat Pembayaran
              </div>
              {selectedInvoice.payments.length === 0 ? (
                <p className="mt-2 rounded-inner border border-avara-border bg-avara-canvas p-3.5 text-avara-muted">
                  Belum ada pembayaran tercatat.
                </p>
              ) : (
                <div className="mt-2 space-y-2">
                  {selectedInvoice.payments.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-inner border border-avara-border bg-avara-canvas p-3"
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span className="font-mono text-avara-navy">{formatIdr(p.amountIdr)}</span>
                        <StatusBadge
                          label={p.status}
                          tone={p.status === 'CONFIRMED' ? 'success' : 'warning'}
                        />
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-avara-muted">
                        {p.method} · Ref: {p.providerReference}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </AvaraDialog>

      {/* Record Manual Payment Modal */}
      <AvaraDialog
        open={Boolean(payModalInv)}
        onClose={() => setPayModalInv(null)}
        title="Catat Pembayaran Manual"
        subtitle={
          payModalInv
            ? `${payModalInv.invoiceNumber} · Sisa ${formatIdr(payModalInv.remainingAmountIdr)}`
            : undefined
        }
        maxWidthClass="max-w-md"
      >
        {payModalInv && (
          <form onSubmit={handleRecordManualPayment} className="space-y-4 text-xs">
            <div>
              <label className="mb-1.5 block font-semibold text-avara-navy">Metode Pembayaran</label>
              <select
                value={payMethod}
                onChange={(e) =>
                  setPayMethod(e.target.value as 'MANUAL_BANK_TRANSFER' | 'MANUAL_CASH')
                }
                className="avara-input h-10 w-full px-3"
              >
                <option value="MANUAL_BANK_TRANSFER">Transfer Bank Manual</option>
                <option value="MANUAL_CASH">Tunai di Kasir Pengelola</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block font-semibold text-avara-navy">Nominal (IDR)</label>
              <input
                type="number"
                required
                min={1}
                value={payAmount}
                onChange={(e) => setPayAmount(Number(e.target.value))}
                className="avara-input h-10 w-full px-3 font-mono"
              />
            </div>
            <div>
              <label className="mb-1.5 block font-semibold text-avara-navy">
                Nomor Referensi Bukti Transfer (Unik)
              </label>
              <input
                required
                minLength={4}
                placeholder="Mis. MAN-17000000"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                className="avara-input h-10 w-full px-3 font-mono"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayModalInv(null)}
                className="h-10 rounded-inner border border-avara-border px-4 font-semibold text-avara-ink"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-10 rounded-inner bg-avara-navy px-5 font-semibold text-white disabled:opacity-50"
              >
                Konfirmasi Pembayaran
              </button>
            </div>
          </form>
        )}
      </AvaraDialog>
    </div>
  );
}
