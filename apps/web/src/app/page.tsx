'use client';

import type { OccupancyMode } from '@avara/shared-types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  Building2,
  ClipboardList,
  Cpu,
  KeyRound,
  Package,
  RefreshCw,
  Search,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AccessControlPanel } from '@/components/access-control-panel';
import { AppShell, type CurrentStaffUser, type DemoRoleItem } from '@/components/app-shell';
import { AvaraDialog } from '@/components/avara-dialog';
import { BillingPanel } from '@/components/billing-panel';
import { CctvPanel } from '@/components/cctv-panel';
import { CommsEmergencyPanel } from '@/components/comms-emergency-panel';
import { FacilitiesPanel } from '@/components/facilities-panel';
import { IotDevicesPanel } from '@/components/iot-devices-panel';
import { MaintenancePanel } from '@/components/maintenance-panel';
import { PackagesPanel } from '@/components/packages-panel';
import { RolesSecurityPanel } from '@/components/roles-security-panel';
import { SmartImage } from '@/components/smart-image';
import { StatusBadge, type BadgeTone } from '@/components/status-badge';
import { useToast } from '@/components/toast-provider';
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
  const qc = useQueryClient();
  const { notify } = useToast();
  const [activeSection, setActiveSection] = useState('overview');
  const [selectedAudit, setSelectedAudit] = useState<AuditItem | null>(null);
  const [auditSearch, setAuditSearch] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);
  const [switchingRole, setSwitchingRole] = useState(false);

  const appConfigQuery = useQuery({
    queryKey: ['public-app-config'],
    queryFn: () =>
      apiRequest<{ demoModeEnabled?: boolean; demoAccounts?: DemoRoleItem[] }>('/app-config'),
    retry: false,
  });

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

  const user = meQuery.data;

  const overviewQuery = useQuery({
    queryKey: ['overview'],
    queryFn: () => apiRequest<OverviewPayload>('/overview'),
    enabled: Boolean(user),
  });

  // Real operational telemetry for Overview operational summary strip (strictly permission-gated)
  const devicesSummaryQuery = useQuery({
    queryKey: ['overview-devices-summary'],
    queryFn: () =>
      apiRequest<{ devices: Array<{ id: string; lifecycleStatus: string }> }>('/devices'),
    enabled: Boolean(user && activeSection === 'overview' && user.permissions.includes('devices:read:scoped')),
  });

  const ticketsSummaryQuery = useQuery({
    queryKey: ['overview-tickets-summary'],
    queryFn: () => apiRequest<Array<{ id: string; status: string; priority: string }>>('/maintenance/tickets'),
    enabled: Boolean(user && activeSection === 'overview' && user.permissions.includes('maintenance:read:scoped')),
  });

  const packagesSummaryQuery = useQuery({
    queryKey: ['overview-packages-summary'],
    queryFn: () => apiRequest<Array<{ id: string; status: string }>>('/packages'),
    enabled: Boolean(user && activeSection === 'overview' && user.permissions.includes('packages:read:scoped')),
  });

  const visitorsSummaryQuery = useQuery({
    queryKey: ['overview-visitors-summary'],
    queryFn: () => apiRequest<Array<{ id: string; status: string }>>('/visitors/invitations'),
    enabled: Boolean(
      user &&
        activeSection === 'overview' &&
        (user.permissions.includes('visitors:manage') || user.permissions.includes('visitors:verify')),
    ),
  });

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await apiRequest('/auth/logout', { method: 'POST', body: '{}' });
    } finally {
      router.replace('/login');
    }
  }

  async function handleSwitchDemoRole(role: string) {
    setSwitchingRole(true);
    try {
      const res = await apiRequest<{ user: { fullName: string; roles: string[] } }>(
        '/auth/demo-login',
        {
          method: 'POST',
          body: JSON.stringify({ role }),
        },
      );
      await qc.invalidateQueries();
      setActiveSection(role === 'TECHNICIAN' ? 'maintenance' : role === 'SECURITY' ? 'access' : 'overview');
      notify(`Mode Demo aktif sebagai ${res.user.fullName} (${res.user.roles.join(', ')}).`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal berpindah role demo.', 'danger');
    } finally {
      setSwitchingRole(false);
    }
  }

  if (meQuery.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-avara-canvas p-8">
        <div className="w-full max-w-5xl space-y-5">
          <div className="skeleton-shimmer h-10 w-64 rounded-xl" />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="skeleton-shimmer h-56 rounded-card lg:col-span-7" />
            <div className="grid grid-cols-2 gap-4 lg:col-span-5">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="skeleton-shimmer h-26 rounded-card" />
              ))}
            </div>
          </div>
          <div className="skeleton-shimmer h-64 rounded-card" />
        </div>
      </div>
    );
  }

  if (meQuery.isError || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-avara-canvas p-6">
        <div className="avara-surface max-w-md p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#FEF3F2] text-avara-coral">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-base font-bold text-avara-navy">Sesi Tidak Tersedia</h2>
          <p className="mt-1.5 text-sm text-avara-muted">
            {meQuery.error instanceof Error
              ? meQuery.error.message
              : 'Silakan masuk kembali untuk mengakses dashboard.'}
          </p>
          <button
            type="button"
            onClick={() => router.replace('/login')}
            className="mt-5 h-11 rounded-inner bg-avara-navy px-5 text-sm font-semibold text-white transition hover:bg-avara-navy-hover"
          >
            Ke Halaman Login
          </button>
        </div>
      </div>
    );
  }

  const ov = overviewQuery.data;
  const occ = ov?.metrics.occupancySummary;
  const totalScoped = Math.max(1, ov?.metrics.scopedUnitsCount ?? 0);
  const occupiedCount = (occ?.TENANT_OCCUPIED ?? 0) + (occ?.OWNER_OCCUPIED ?? 0);
  const occupancyRate = ov ? Math.round((occupiedCount / totalScoped) * 100) : 0;

  const onlineDevices = (devicesSummaryQuery.data?.devices ?? []).filter((d) => d.lifecycleStatus === 'ONLINE').length;
  const totalDevices = devicesSummaryQuery.data?.devices.length ?? 0;
  const openTickets = (ticketsSummaryQuery.data ?? []).filter(
    (t) => t.status !== 'CLOSED' && t.status !== 'RESOLVED' && t.status !== 'CANCELLED',
  ).length;
  const waitingPackages = (packagesSummaryQuery.data ?? []).filter(
    (p) => p.status !== 'PICKED_UP' && p.status !== 'RETURNED',
  ).length;
  const activeVisitors = (visitorsSummaryQuery.data ?? []).filter((v) => v.status === 'ACTIVE').length;

  const filteredAudits = (ov?.recentAudits ?? []).filter((log) => {
    if (!auditSearch.trim()) return true;
    const q = auditSearch.toLowerCase();
    return `${log.action} ${log.resourceType} ${log.actor?.fullName ?? ''} ${log.result}`
      .toLowerCase()
      .includes(q);
  });

  return (
    <AppShell
      user={user}
      activeSection={activeSection}
      onSelectSection={setActiveSection}
      onLogout={handleLogout}
      loggingOut={loggingOut}
      demoAccounts={appConfigQuery.data?.demoModeEnabled ? appConfigQuery.data.demoAccounts : undefined}
      onSwitchDemoRole={handleSwitchDemoRole}
      switchingRole={switchingRole}
    >
      {overviewQuery.isLoading && (activeSection === 'overview' || activeSection === 'audit') && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="skeleton-shimmer h-56 rounded-card lg:col-span-7" />
            <div className="grid grid-cols-2 gap-4 lg:col-span-5">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="skeleton-shimmer h-26 rounded-card" />
              ))}
            </div>
          </div>
          <div className="skeleton-shimmer h-72 rounded-card" />
        </div>
      )}

      {overviewQuery.isError && (activeSection === 'overview' || activeSection === 'audit') && (
        <div className="rounded-card border border-[#FBCAC5] bg-[#FEF3F2] p-6">
          <h2 className="text-sm font-bold text-avara-coral">
            {overviewQuery.error instanceof ApiClientError &&
            overviewQuery.error.code === 'ACCESS_DENIED'
              ? 'Akses Dibatasi Berdasarkan Role'
              : 'Gagal Memuat Data Operasional'}
          </h2>
          <p className="mt-1 text-sm text-avara-ink/80">
            {overviewQuery.error instanceof Error
              ? overviewQuery.error.message
              : 'Terjadi gangguan koneksi ke backend.'}
          </p>
          <button
            type="button"
            onClick={() => void overviewQuery.refetch()}
            className="mt-4 inline-flex items-center gap-2 rounded-inner bg-avara-navy px-4 py-2 text-xs font-semibold text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Muat Ulang Data
          </button>
        </div>
      )}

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
      ) : activeSection === 'security' ? (
        <RolesSecurityPanel user={user} />
      ) : (
        ov && (
          <div className="space-y-6">
            {activeSection === 'overview' && (
              <>
                {/* Asymmetric Luxury Property Command Composition */}
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  {/* Hero Property & Occupancy Visual Card */}
                  <section className="relative overflow-hidden rounded-card bg-avara-navy-deep text-white shadow-elevated lg:col-span-7">
                    <SmartImage
                      src="/images/hero-residence.jpg"
                      alt="AVARA Residence"
                      priority
                      className="absolute inset-0 h-full w-full object-cover opacity-45"
                    />
                    <div className="absolute inset-0 bg-gradient-to-r from-avara-navy-deep via-avara-navy/90 to-avara-navy/60" />

                    <div className="relative z-10 flex h-full flex-col justify-between p-6 sm:p-7">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-avara-gold-accent">
                            {ov.building?.code ?? 'AVARA-01'} · SMART LIVING OPERATIONS
                          </div>
                          <h2 className="mt-1.5 text-xl font-bold tracking-tight text-white sm:text-2xl">
                            {ov.building?.name ?? 'AVARA Residence'}
                          </h2>
                          <p className="mt-0.5 text-xs text-slate-300">
                            {ov.building?.address ?? 'Jakarta, Indonesia'} ·{' '}
                            {ov.building?.counts.floors ?? 0} Lantai · {ov.building?.counts.areas ?? 0}{' '}
                            Area Umum
                          </p>
                        </div>
                        <div className="rounded-xl border border-avara-gold-accent/35 bg-white/10 px-4 py-2 text-right backdrop-blur-sm">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-avara-gold-bg">
                            Okupansi Terisi
                          </div>
                          <div className="font-mono text-2xl font-bold tabular-nums text-white">
                            {occupancyRate}%
                          </div>
                        </div>
                      </div>

                      {/* Segmented Occupancy Bar */}
                      <div className="mt-6 space-y-2.5">
                        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-white/15">
                          <div
                            style={{ width: `${((occ?.TENANT_OCCUPIED ?? 0) / totalScoped) * 100}%` }}
                            className="bg-sky-400 transition-all"
                            title="Tenant Occupied"
                          />
                          <div
                            style={{ width: `${((occ?.OWNER_OCCUPIED ?? 0) / totalScoped) * 100}%` }}
                            className="bg-emerald-400 transition-all"
                            title="Owner Occupied"
                          />
                          <div
                            style={{ width: `${((occ?.UNDER_HANDOVER ?? 0) / totalScoped) * 100}%` }}
                            className="bg-amber-400 transition-all"
                            title="Under Handover"
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-200">
                          <div className="flex flex-wrap items-center gap-4">
                            <span className="inline-flex items-center gap-1.5">
                              <span className="h-2 w-2 rounded-full bg-sky-400" />
                              Tenant: <strong className="font-mono">{occ?.TENANT_OCCUPIED ?? 0}</strong>
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <span className="h-2 w-2 rounded-full bg-emerald-400" />
                              Owner: <strong className="font-mono">{occ?.OWNER_OCCUPIED ?? 0}</strong>
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <span className="h-2 w-2 rounded-full bg-slate-400" />
                              Vacant: <strong className="font-mono">{occ?.VACANT ?? 0}</strong>
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setActiveSection('units')}
                            className="inline-flex items-center gap-1 font-semibold text-avara-gold-bg transition hover:text-white"
                          >
                            Kelola Unit <ArrowUpRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* 2x2 Hierarchical Primary KPI Grid */}
                  <div className="grid grid-cols-2 gap-4 lg:col-span-5">
                    <div className="avara-surface flex flex-col justify-between p-5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-avara-muted">Unit Dalam Scope</span>
                        <Building2 className="h-4 w-4 text-avara-gold" aria-hidden="true" />
                      </div>
                      <div className="mt-3 font-mono text-3xl font-bold tabular-nums text-avara-navy">
                        {ov.metrics.scopedUnitsCount}
                      </div>
                      <div className="mt-2 text-[11px] text-avara-muted">
                        {ov.metrics.activeLeasesCount} kontrak sewa aktif
                      </div>
                    </div>

                    <div className="avara-surface flex flex-col justify-between p-5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-avara-muted">Akun Aktif</span>
                        <Users className="h-4 w-4 text-avara-gold" aria-hidden="true" />
                      </div>
                      <div className="mt-3 font-mono text-3xl font-bold tabular-nums text-avara-navy">
                        {ov.metrics.activeAccountsCount}
                      </div>
                      <div className="mt-2">
                        <StatusBadge label="Argon2id + RBAC" tone="gold" />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setActiveSection('devices')}
                      className="avara-surface group flex flex-col justify-between p-5 text-left transition hover:border-avara-gold-border"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-avara-muted">Perangkat IoT</span>
                        <Cpu className="h-4 w-4 text-avara-sage transition group-hover:scale-105" />
                      </div>
                      <div className="mt-3 font-mono text-3xl font-bold tabular-nums text-avara-navy">
                        {totalDevices > 0 ? `${onlineDevices}/${totalDevices}` : '—'}
                      </div>
                      <div className="mt-2 text-[11px] text-avara-muted">
                        {totalDevices > 0 ? 'Perangkat berstatus ONLINE' : 'Lihat status MQTT'}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveSection('maintenance')}
                      className="avara-surface group flex flex-col justify-between p-5 text-left transition hover:border-avara-gold-border"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-avara-muted">Tiket Terbuka</span>
                        <ClipboardList className="h-4 w-4 text-avara-gold transition group-hover:scale-105" />
                      </div>
                      <div className="mt-3 font-mono text-3xl font-bold tabular-nums text-avara-navy">
                        {ticketsSummaryQuery.data ? openTickets : '—'}
                      </div>
                      <div className="mt-2 text-[11px] text-avara-muted">
                        Maintenance &amp; work orders
                      </div>
                    </button>
                  </div>
                </div>

                {/* Operational Pulse Strip (Packages, Visitors, Access Shortcuts) */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <button
                    type="button"
                    onClick={() => setActiveSection('packages')}
                    className="avara-surface flex items-center justify-between px-5 py-4 text-left transition hover:border-avara-gold-border"
                  >
                    <div className="flex items-center gap-3.5">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-avara-gold-bg text-avara-gold">
                        <Package className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-avara-muted">Paket Menunggu</div>
                        <div className="font-mono text-lg font-bold tabular-nums text-avara-navy">
                          {packagesSummaryQuery.data ? `${waitingPackages} Paket` : 'Resepsionis'}
                        </div>
                      </div>
                    </div>
                    <ArrowUpRight className="h-4 w-4 text-avara-muted" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveSection('visitors')}
                    className="avara-surface flex items-center justify-between px-5 py-4 text-left transition hover:border-avara-gold-border"
                  >
                    <div className="flex items-center gap-3.5">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EFF5FC] text-[#1D4E89]">
                        <Users className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-avara-muted">Undangan Tamu Aktif</div>
                        <div className="font-mono text-lg font-bold tabular-nums text-avara-navy">
                          {visitorsSummaryQuery.data ? `${activeVisitors} Aktif` : 'Verifikasi Tamu'}
                        </div>
                      </div>
                    </div>
                    <ArrowUpRight className="h-4 w-4 text-avara-muted" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveSection('access')}
                    className="avara-surface flex items-center justify-between px-5 py-4 text-left transition hover:border-avara-gold-border"
                  >
                    <div className="flex items-center gap-3.5">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ECFDF3] text-avara-sage">
                        <KeyRound className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-avara-muted">Smart Door Access</div>
                        <div className="text-sm font-bold text-avara-navy">Live Access Feed</div>
                      </div>
                    </div>
                    <ArrowUpRight className="h-4 w-4 text-avara-muted" />
                  </button>
                </div>

                {/* Unit Occupancy Overview Table */}
                <section className="avara-surface overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-avara-border px-6 py-4">
                    <div>
                      <h2 className="text-sm font-bold text-avara-navy">
                        Ringkasan Okupansi Unit — {ov.building?.name ?? 'AVARA Residence'}
                      </h2>
                      <p className="text-xs text-avara-muted">
                        Status <code className="font-mono text-[11px]">TENANT_OCCUPIED</code>{' '}
                        otomatis membatasi akses pintu, perangkat, dan CCTV privat pemilik unit.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveSection('units')}
                      className="rounded-inner border border-avara-border bg-avara-canvas px-3 py-1.5 text-xs font-semibold text-avara-navy transition hover:bg-avara-subtle"
                    >
                      Buka Manajemen Unit
                    </button>
                  </div>

                  {ov.units.length === 0 ? (
                    <div className="px-6 py-10 text-center text-sm text-avara-muted">
                      Belum ada unit yang termasuk dalam scope akun Anda.
                    </div>
                  ) : (
                    <div
                      tabIndex={0}
                      role="region"
                      aria-label="Tabel status okupansi unit"
                      className="avara-table-region"
                    >
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-avara-border bg-avara-subtle/80 text-[11px] uppercase tracking-wider text-avara-muted">
                          <tr>
                            <th className="px-6 py-3 font-semibold">Kode Unit</th>
                            <th className="px-6 py-3 font-semibold">Lantai</th>
                            <th className="px-6 py-3 font-semibold">Occupancy Mode</th>
                            <th className="px-6 py-3 font-semibold">Status Unit</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-avara-border/70">
                          {ov.units.map((u) => (
                            <tr key={u.id} className="transition hover:bg-avara-canvas/70">
                              <td className="px-6 py-3.5 font-mono font-bold tabular-nums text-avara-navy">
                                Unit {u.unitCode}
                              </td>
                              <td className="px-6 py-3.5 text-xs font-medium text-avara-ink">
                                {u.floor.name}
                              </td>
                              <td className="px-6 py-3.5">
                                <StatusBadge
                                  label={u.occupancyMode}
                                  tone={occupancyTone(u.occupancyMode)}
                                />
                              </td>
                              <td className="px-6 py-3.5 text-xs font-semibold text-avara-muted">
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

            {/* Append-Only Audit Log Section */}
            <section className="avara-surface overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-avara-border px-6 py-4">
                <div>
                  <h2 className="text-sm font-bold text-avara-navy">
                    Aktivitas Audit Terbaru (Append-Only)
                  </h2>
                  <p className="text-xs text-avara-muted">
                    Klik baris kejadian untuk memeriksa detail metadata dan identitas aktor.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-avara-muted" />
                    <input
                      type="search"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder="Filter aksi / aktor..."
                      className="avara-input h-9 w-48 pl-8 pr-3 text-xs sm:w-56"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void overviewQuery.refetch()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-inner border border-avara-border bg-white px-3 text-xs font-semibold text-avara-navy transition hover:bg-avara-subtle"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Segarkan
                  </button>
                </div>
              </div>

              <div
                tabIndex={0}
                role="region"
                aria-label="Tabel log audit terbaru"
                className="avara-table-region"
              >
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-avara-border bg-avara-subtle/80 text-[11px] uppercase tracking-wider text-avara-muted">
                    <tr>
                      <th className="px-6 py-3 font-semibold">Waktu (WIB)</th>
                      <th className="px-6 py-3 font-semibold">Aktor</th>
                      <th className="px-6 py-3 font-semibold">Aksi</th>
                      <th className="px-6 py-3 font-semibold">Resource</th>
                      <th className="px-6 py-3 font-semibold">Hasil</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-avara-border/70">
                    {filteredAudits.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-6 py-10 text-center text-sm text-avara-muted">
                          Tidak ada catatan audit yang cocok.
                        </td>
                      </tr>
                    ) : (
                      filteredAudits.map((log) => (
                        <tr
                          key={log.id}
                          onClick={() => setSelectedAudit(log)}
                          className="cursor-pointer transition hover:bg-avara-canvas/80"
                        >
                          <td className="whitespace-nowrap px-6 py-3.5 font-mono text-xs tabular-nums text-avara-muted">
                            {formatJakartaDateTime(log.occurredAt)}
                          </td>
                          <td className="px-6 py-3.5 text-xs font-semibold text-avara-ink">
                            {log.actor?.fullName ?? 'System / Anonymous'}
                          </td>
                          <td className="px-6 py-3.5 font-mono text-xs font-semibold text-avara-navy">
                            {log.action}
                          </td>
                          <td className="px-6 py-3.5 text-xs text-avara-muted">
                            {log.resourceType}
                          </td>
                          <td className="px-6 py-3.5">
                            <StatusBadge label={log.result} tone={auditTone(log.result)} />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )
      )}

      {/* Native <dialog> Slide-Over Audit Inspector */}
      <AvaraDialog
        open={Boolean(selectedAudit)}
        onClose={() => setSelectedAudit(null)}
        variant="drawer"
        maxWidthClass="max-w-md"
        title="Detail Audit Event"
        subtitle={selectedAudit ? `${selectedAudit.resourceType} · Append-Only Record` : undefined}
      >
        {selectedAudit && (
          <dl className="space-y-4 text-sm">
            <div className="flex items-center justify-between rounded-inner border border-avara-border bg-avara-canvas px-4 py-3">
              <span className="font-mono text-xs font-bold text-avara-navy">
                {selectedAudit.action}
              </span>
              <StatusBadge label={selectedAudit.result} tone={auditTone(selectedAudit.result)} />
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-avara-muted">
                Waktu (WIB)
              </dt>
              <dd className="mt-1 font-mono text-xs tabular-nums text-avara-ink">
                {formatJakartaDateTime(selectedAudit.occurredAt)}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-avara-muted">
                Aktor
              </dt>
              <dd className="mt-1 text-xs font-medium text-avara-ink">
                {selectedAudit.actor
                  ? `${selectedAudit.actor.fullName} (${selectedAudit.actor.email})`
                  : 'System / Anonymous'}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-avara-muted">
                Resource &amp; IP
              </dt>
              <dd className="mt-1 font-mono text-xs text-avara-ink">
                {selectedAudit.resourceType}
                {selectedAudit.resourceId ? ` #${selectedAudit.resourceId}` : ''} ·{' '}
                {selectedAudit.ipAddress ?? 'internal'}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-avara-muted">
                Metadata Payload
              </dt>
              <dd className="mt-1.5 overflow-x-auto rounded-inner border border-avara-border bg-avara-canvas p-3.5 font-mono text-xs text-avara-navy">
                <pre className="whitespace-pre-wrap break-words">
                  {JSON.stringify(selectedAudit.metadata, null, 2)}
                </pre>
              </dd>
            </div>
          </dl>
        )}
      </AvaraDialog>
    </AppShell>
  );
}
