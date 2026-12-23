'use client';

import type { OccupancyMode } from '@avara/shared-types';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, ShieldAlert, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AccessControlPanel } from '@/components/access-control-panel';
import { AppShell, type CurrentStaffUser } from '@/components/app-shell';
import { BillingPanel } from '@/components/billing-panel';
import { CctvPanel } from '@/components/cctv-panel';
import { CommsEmergencyPanel } from '@/components/comms-emergency-panel';
import { FacilitiesPanel } from '@/components/facilities-panel';
import { IotDevicesPanel } from '@/components/iot-devices-panel';
import { MaintenancePanel } from '@/components/maintenance-panel';
import { PackagesPanel } from '@/components/packages-panel';
import { StatusBadge, type BadgeTone } from '@/components/status-badge';
import { UnitsResidentsPanel } from '@/components/units-residents-panel';
import { VisitorsPanel } from '@/components/visitors-panel';
import { ApiClientError, apiRequest, formatJakartaDateTime } from '@/lib/api';

interface AuditItem {
  id: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  result: 'SUCCESS' | 'FAILURE' | 'DENIED';
  ipAddress: string | null;
  occurredAt: string;
  metadata: Record<string, unknown>;
  actor: { fullName: string; email: string } | null;
}

interface OverviewPayload {
  building: {
    id: string;
    code: string;
    name: string;
    timezone: string;
    address: string;
    counts: { floors: number; areas: number; units: number };
  } | null;
  metrics: {
    scopedUnitsCount: number;
    activeLeasesCount: number;
    activeAccountsCount: number;
    occupancySummary: Record<OccupancyMode, number>;
  };
  units: Array<{
    id: string;
    unitCode: string;
    occupancyMode: OccupancyMode;
    status: string;
    floor: { floorNumber: number; name: string };
  }>;
  recentAudits: AuditItem[];
}

function occupancyTone(mode: OccupancyMode): BadgeTone {
  switch (mode) {
    case 'TENANT_OCCUPIED':
      return 'info';
    case 'OWNER_OCCUPIED':
      return 'success';
    case 'UNDER_HANDOVER':
      return 'warning';
    default:
      return 'neutral';
  }
}

function auditTone(result: AuditItem['result']): BadgeTone {
  if (result === 'SUCCESS') return 'success';
  if (result === 'DENIED') return 'danger';
  return 'warning';
}

export default function DashboardPage() {
  const router = useRouter();
  const [activeSection, setActiveSection] = useState('overview');
  const [selectedAudit, setSelectedAudit] = useState<AuditItem | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const meQuery = useQuery({
    queryKey: ['auth-me'],
    queryFn: () => apiRequest<CurrentStaffUser>('/auth/me'),
    retry: false,
  });

  useEffect(() => {
    if (meQuery.error instanceof ApiClientError && meQuery.error.status === 401) {
      router.replace('/login');
    }
  }, [meQuery.error, router]);

  const overviewQuery = useQuery({
    queryKey: ['overview'],
    queryFn: () => apiRequest<OverviewPayload>('/overview'),
    enabled: Boolean(meQuery.data),
  });

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await apiRequest('/auth/logout', { method: 'POST', body: '{}' });
    } finally {
      router.replace('/login');
    }
  }

  // State 1: Initial / Skeleton Loading
  if (meQuery.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-avara-canvas p-8">
        <div className="w-full max-w-4xl space-y-4">
          <div className="skeleton-shimmer h-10 w-64 rounded-lg" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="skeleton-shimmer h-28 rounded-xl" />
            ))}
          </div>
          <div className="skeleton-shimmer h-64 rounded-xl" />
        </div>
      </div>
    );
  }

  if (meQuery.isError || !meQuery.data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-avara-canvas p-6">
        <div className="max-w-md rounded-xl border border-avara-border bg-white p-6 text-center">
          <ShieldAlert className="mx-auto h-8 w-8 text-[#B42318]" />
          <h2 className="mt-3 text-base font-semibold text-gray-900">Sesi Tidak Tersedia</h2>
          <p className="mt-1 text-sm text-gray-600">
            {meQuery.error instanceof Error
              ? meQuery.error.message
              : 'Silakan masuk kembali untuk mengakses dashboard.'}
          </p>
          <button
            type="button"
            onClick={() => router.replace('/login')}
            className="mt-4 rounded-lg bg-avara-navy px-4 py-2 text-sm font-medium text-white"
          >
            Ke Halaman Login
          </button>
        </div>
      </div>
    );
  }

  const user = meQuery.data;

  return (
    <AppShell
      user={user}
      activeSection={activeSection}
      onSelectSection={setActiveSection}
      onLogout={handleLogout}
      loggingOut={loggingOut}
    >
      {/* State 2: Content Loading Skeleton */}
      {overviewQuery.isLoading && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="skeleton-shimmer h-28 rounded-xl border border-avara-border" />
            ))}
          </div>
          <div className="skeleton-shimmer h-72 rounded-xl border border-avara-border" />
        </div>
      )}

      {/* State 3 & 4: Permission Denied or Error with Retry */}
      {overviewQuery.isError && (
        <div className="rounded-xl border border-[#FECDCA] bg-[#FEF3F2] p-6">
          <h2 className="text-sm font-semibold text-[#B42318]">
            {overviewQuery.error instanceof ApiClientError &&
            overviewQuery.error.code === 'ACCESS_DENIED'
              ? 'Akses Dibatasi Berdasarkan Role'
              : 'Gagal Memuat Data Operasional'}
          </h2>
          <p className="mt-1 text-sm text-gray-700">
            {overviewQuery.error instanceof Error
              ? overviewQuery.error.message
              : 'Terjadi gangguan koneksi ke backend.'}
          </p>
          <button
            type="button"
            onClick={() => void overviewQuery.refetch()}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-avara-navy px-3.5 py-2 text-xs font-medium text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Muat Ulang Data
          </button>
        </div>
      )}

      {/* State 5: Populated Operational View */}
      {activeSection === 'units' ? (
        <UnitsResidentsPanel user={user} />
      ) : activeSection === 'access' ? (
        <AccessControlPanel user={user} />
      ) : activeSection === 'devices' ? (
        <IotDevicesPanel user={user} />
      ) : activeSection === 'maintenance' ? (
        <MaintenancePanel user={user} />
      ) : activeSection === 'packages' ? (
        <PackagesPanel user={user} />
      ) : activeSection === 'visitors' ? (
        <VisitorsPanel user={user} />
      ) : activeSection === 'facilities' ? (
        <FacilitiesPanel user={user} />
      ) : activeSection === 'comms' ? (
        <CommsEmergencyPanel user={user} />
      ) : activeSection === 'cctv' ? (
        <CctvPanel user={user} />
      ) : activeSection === 'billing' ? (
        <BillingPanel user={user} />
      ) : (
        overviewQuery.data && (
        <div className="space-y-6">
          {activeSection === 'overview' && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-xl border border-avara-border bg-white p-5">
                  <div className="text-xs font-medium text-gray-500">Unit Dalam Scope</div>
                  <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-avara-navy">
                    {overviewQuery.data.metrics.scopedUnitsCount}
                  </div>
                  <div className="mt-2">
                    <StatusBadge
                      label={`${overviewQuery.data.building?.counts.floors ?? 0} Lantai · ${overviewQuery.data.building?.counts.areas ?? 0} Area`}
                      tone="neutral"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-avara-border bg-white p-5">
                  <div className="text-xs font-medium text-gray-500">Lease Sewa Aktif</div>
                  <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-avara-navy">
                    {overviewQuery.data.metrics.activeLeasesCount}
                  </div>
                  <div className="mt-2">
                    <StatusBadge
                      label={`${overviewQuery.data.metrics.occupancySummary.TENANT_OCCUPIED} Tenant Occupied`}
                      tone="info"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-avara-border bg-white p-5">
                  <div className="text-xs font-medium text-gray-500">Unit Owner Occupied</div>
                  <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-avara-navy">
                    {overviewQuery.data.metrics.occupancySummary.OWNER_OCCUPIED}
                  </div>
                  <div className="mt-2">
                    <StatusBadge
                      label={`${overviewQuery.data.metrics.occupancySummary.VACANT} Vacant`}
                      tone="success"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-avara-border bg-white p-5">
                  <div className="text-xs font-medium text-gray-500">Akun Aktif Terdaftar</div>
                  <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-avara-navy">
                    {overviewQuery.data.metrics.activeAccountsCount}
                  </div>
                  <div className="mt-2">
                    <StatusBadge label="Argon2id + RBAC" tone="gold" />
                  </div>
                </div>
              </div>

              <section className="rounded-xl border border-avara-border bg-white">
                <div className="flex items-center justify-between border-b border-avara-border px-5 py-4">
                  <div>
                    <h2 className="text-sm font-semibold text-avara-navy">
                      Status Okupansi Unit — {overviewQuery.data.building?.name ?? 'AVARA Residence'}
                    </h2>
                    <p className="text-xs text-gray-500">
                      Status TENANT_OCCUPIED otomatis membatasi akses fisik, kontrol perangkat, dan CCTV privat pemilik unit.
                    </p>
                  </div>
                </div>

                {overviewQuery.data.units.length === 0 ? (
                  <div className="px-6 py-10 text-center text-sm text-gray-500">
                    Belum ada unit yang termasuk dalam scope akun Anda.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-avara-border bg-avara-subtle text-xs uppercase text-gray-600">
                        <tr>
                          <th className="px-5 py-3 font-semibold">Kode Unit</th>
                          <th className="px-5 py-3 font-semibold">Lantai</th>
                          <th className="px-5 py-3 font-semibold">Occupancy Mode</th>
                          <th className="px-5 py-3 font-semibold">Status Unit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-avara-border">
                        {overviewQuery.data.units.map((u) => (
                          <tr key={u.id} className="hover:bg-avara-canvas">
                            <td className="px-5 py-3 font-mono font-semibold tabular-nums text-avara-navy">
                              {u.unitCode}
                            </td>
                            <td className="px-5 py-3 text-gray-700">{u.floor.name}</td>
                            <td className="px-5 py-3">
                              <StatusBadge
                                label={u.occupancyMode}
                                tone={occupancyTone(u.occupancyMode)}
                              />
                            </td>
                            <td className="px-5 py-3 text-xs font-medium text-gray-600">
                              {u.status}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}

          {/* Audit Logs Section (shown both on Overview & dedicated Audit view) */}
          <section className="rounded-xl border border-avara-border bg-white">
            <div className="flex items-center justify-between border-b border-avara-border px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-avara-navy">
                  Aktivitas Audit Terbaru (Append-Only)
                </h2>
                <p className="text-xs text-gray-500">
                  Klik baris untuk melihat metadata lengkap pada panel detail.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void overviewQuery.refetch()}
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
                    <th className="px-5 py-3 font-semibold">Waktu (WIB)</th>
                    <th className="px-5 py-3 font-semibold">Aktor</th>
                    <th className="px-5 py-3 font-semibold">Aksi</th>
                    <th className="px-5 py-3 font-semibold">Resource</th>
                    <th className="px-5 py-3 font-semibold">Hasil</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-avara-border">
                  {overviewQuery.data.recentAudits.map((log) => (
                    <tr
                      key={log.id}
                      onClick={() => setSelectedAudit(log)}
                      className="cursor-pointer transition hover:bg-avara-canvas"
                    >
                      <td className="whitespace-nowrap px-5 py-3 font-mono text-xs tabular-nums text-gray-600">
                        {formatJakartaDateTime(log.occurredAt)}
                      </td>
                      <td className="px-5 py-3 text-gray-900">
                        {log.actor?.fullName ?? 'System / Anonymous'}
                      </td>
                      <td className="px-5 py-3 font-mono text-xs font-medium text-avara-navy">
                        {log.action}
                      </td>
                      <td className="px-5 py-3 text-xs text-gray-600">{log.resourceType}</td>
                      <td className="px-5 py-3">
                        <StatusBadge label={log.result} tone={auditTone(log.result)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
        )
      )}

      {/* Detail Drawer (Mode A: keeps tables spacious) */}
      {selectedAudit && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-black/30"
          role="dialog"
          aria-modal="true"
          aria-label="Detail Audit Log"
          onClick={() => setSelectedAudit(null)}
        >
          <div
            className="flex h-full w-full max-w-md flex-col border-l border-avara-border bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-avara-border pb-4">
              <h3 className="text-sm font-semibold text-avara-navy">Detail Audit Event</h3>
              <button
                type="button"
                onClick={() => setSelectedAudit(null)}
                aria-label="Tutup panel detail"
                className="rounded-md p-1 text-gray-500 hover:bg-avara-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="mt-4 space-y-3 text-sm">
              <div>
                <dt className="text-xs text-gray-500">Action</dt>
                <dd className="font-mono font-semibold text-avara-navy">{selectedAudit.action}</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Waktu (WIB)</dt>
                <dd className="font-mono text-xs tabular-nums">
                  {formatJakartaDateTime(selectedAudit.occurredAt)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Aktor</dt>
                <dd>{selectedAudit.actor ? `${selectedAudit.actor.fullName} (${selectedAudit.actor.email})` : 'System'}</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Resource</dt>
                <dd className="font-mono text-xs">
                  {selectedAudit.resourceType} {selectedAudit.resourceId ? `#${selectedAudit.resourceId}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Metadata</dt>
                <dd className="mt-1 overflow-x-auto rounded-lg bg-avara-subtle p-3 font-mono text-xs text-gray-800">
                  {JSON.stringify(selectedAudit.metadata, null, 2)}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      )}
    </AppShell>
  );
}
