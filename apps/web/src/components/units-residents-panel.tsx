'use client';

import type { OccupancyMode } from '@avara/shared-types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpDown,
  Building2,
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { apiRequest, formatJakartaDateTime } from '@/lib/api';
import type { CurrentStaffUser } from './app-shell';
import { AvaraDialog } from './avara-dialog';
import { StatusBadge, type BadgeTone } from './status-badge';
import { useToast } from './toast-provider';

interface UnitRow {
  id: string;
  unitCode: string;
  status: string;
  occupancyMode: OccupancyMode;
  bedroomCount: number;
  areaSqm: number;
  floor: { id: string; floorNumber: number; name: string };
  activeMembersCount: number;
  activeMembers: Array<{
    relationshipId: string;
    relationshipType: string;
    user: { id: string; fullName: string; email: string; accountStatus: string };
  }>;
  activeLease: {
    id: string;
    startsAt: string;
    endsAt: string;
    tenant: { id: string; fullName: string; email: string };
  } | null;
}

interface BuildingInfo {
  id: string;
  name: string;
  floors: Array<{ id: string; floorNumber: number; name: string }>;
  areas: Array<{ id: string; code: string; name: string; areaType: string }>;
}

interface ResidentListItem {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  accountStatus: string;
  roles: string[];
  activeUnits: Array<{ unitId: string; unitCode: string; relationshipType: string }>;
}

interface LeaseRow {
  id: string;
  startsAt: string;
  endsAt: string;
  status: 'DRAFT' | 'ACTIVE' | 'EXPIRED' | 'TERMINATED';
  notes: string | null;
  unit: { id: string; unitCode: string; occupancyMode: OccupancyMode };
  tenant: { id: string; fullName: string; email: string };
}

interface UnitHistoryResponse {
  relationships: Array<{
    id: string;
    relationshipType: string;
    status: string;
    startsAt: string;
    endsAt: string | null;
    user: { fullName: string; email: string };
  }>;
  leases: Array<{
    id: string;
    status: string;
    startsAt: string;
    endsAt: string;
    tenant: { fullName: string; email: string };
  }>;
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

function initials(name: string): string {
  const p = name.trim().split(/\s+/).filter(Boolean);
  if (p.length === 0) return 'AV';
  return p.length === 1 ? p[0]!.slice(0, 2).toUpperCase() : `${p[0]![0]}${p[p.length - 1]![0]}`.toUpperCase();
}

const PAGE_SIZE = 8;

export function UnitsResidentsPanel({ user }: { user: CurrentStaffUser }) {
  const qc = useQueryClient();
  const { notify } = useToast();
  const canManageUnits = user.permissions.includes('units:manage');
  const canManageLeases = user.permissions.includes('leases:manage');

  const [subTab, setSubTab] = useState<'units' | 'leases' | 'residents'>('units');
  const [occFilter, setOccFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [sortAsc, setSortAsc] = useState(true);
  const [page, setPage] = useState(1);
  const [selectedUnit, setSelectedUnit] = useState<UnitRow | null>(null);

  // Modals
  const [showAddUnit, setShowAddUnit] = useState(false);
  const [newUnitCode, setNewUnitCode] = useState('');
  const [newUnitFloorId, setNewUnitFloorId] = useState('');
  const [newUnitBeds, setNewUnitBeds] = useState(2);

  const [showAddLease, setShowAddLease] = useState(false);
  const [leaseUnitId, setLeaseUnitId] = useState('');
  const [leaseTenantId, setLeaseTenantId] = useState('');
  const [leaseMonths, setLeaseMonths] = useState(12);
  const [terminateTarget, setTerminateTarget] = useState<LeaseRow | null>(null);
  const [terminateReason, setTerminateReason] = useState('');

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');

  const buildingQuery = useQuery({
    queryKey: ['building-current'],
    queryFn: () => apiRequest<BuildingInfo>('/buildings/current'),
  });

  const unitsQuery = useQuery({
    queryKey: ['units', occFilter],
    queryFn: () =>
      apiRequest<UnitRow[]>(
        occFilter === 'ALL' ? '/units' : `/units?occupancyMode=${encodeURIComponent(occFilter)}`,
      ),
  });

  const leasesQuery = useQuery({
    queryKey: ['leases'],
    queryFn: () => apiRequest<LeaseRow[]>('/leases'),
  });

  const residentsQuery = useQuery({
    queryKey: ['residents'],
    queryFn: () => apiRequest<ResidentListItem[]>('/residents'),
    enabled: canManageUnits || user.roles.includes('RECEPTIONIST'),
  });

  const unitHistoryQuery = useQuery({
    queryKey: ['unit-history', selectedUnit?.id],
    queryFn: () => apiRequest<UnitHistoryResponse>(`/units/${selectedUnit!.id}/history`),
    enabled: Boolean(selectedUnit),
  });

  const refreshAll = () => {
    void qc.invalidateQueries({ queryKey: ['units'] });
    void qc.invalidateQueries({ queryKey: ['leases'] });
    void qc.invalidateQueries({ queryKey: ['residents'] });
    void qc.invalidateQueries({ queryKey: ['overview'] });
    if (selectedUnit) {
      void qc.invalidateQueries({ queryKey: ['unit-history', selectedUnit.id] });
    }
  };

  const createUnitMut = useMutation({
    mutationFn: (payload: { floorId: string; unitCode: string; bedroomCount: number }) =>
      apiRequest('/units', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => {
      setShowAddUnit(false);
      setNewUnitCode('');
      notify('Unit baru berhasil ditambahkan dan dicatat ke audit log.', 'success');
      refreshAll();
    },
    onError: (e: Error) => notify(e.message, 'danger'),
  });

  const updateOccupancyMut = useMutation({
    mutationFn: ({ unitId, occupancyMode }: { unitId: string; occupancyMode: OccupancyMode }) =>
      apiRequest(`/units/${unitId}`, {
        method: 'PATCH',
        body: JSON.stringify({ occupancyMode }),
      }),
    onSuccess: () => {
      notify('Status okupansi unit diperbarui.', 'success');
      refreshAll();
    },
    onError: (e: Error) => notify(e.message, 'danger'),
  });

  const inviteFamilyMut = useMutation({
    mutationFn: ({ unitId, email, fullName }: { unitId: string; email: string; fullName?: string }) =>
      apiRequest(`/units/${unitId}/members/invitations`, {
        method: 'POST',
        body: JSON.stringify({
          email,
          fullName: fullName || undefined,
          scopes: ['ACCESS_DOOR', 'ROOM_CONTROL', 'PACKAGES'],
        }),
      }),
    onSuccess: () => {
      setInviteEmail('');
      setInviteName('');
      notify('Anggota keluarga berhasil ditambahkan dengan izin terbatas.', 'success');
      refreshAll();
    },
    onError: (e: Error) => notify(e.message, 'danger'),
  });

  const revokeRelMut = useMutation({
    mutationFn: (relationshipId: string) =>
      apiRequest(`/unit-relationships/${relationshipId}`, { method: 'DELETE' }),
    onSuccess: () => {
      notify('Relasi & akses turunan berhasil dicabut secara atomik.', 'success');
      refreshAll();
    },
    onError: (e: Error) => notify(e.message, 'danger'),
  });

  const createLeaseMut = useMutation({
    mutationFn: (payload: { unitId: string; tenantUserId: string; startsAtUtc: string; endsAtUtc: string }) =>
      apiRequest('/leases', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => {
      setShowAddLease(false);
      notify('Lease diaktifkan. Status unit otomatis berubah ke TENANT_OCCUPIED.', 'success');
      refreshAll();
    },
    onError: (e: Error) => notify(e.message, 'danger'),
  });

  const terminateLeaseMut = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      apiRequest(`/leases/${id}/terminate`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }),
    onSuccess: () => {
      setTerminateTarget(null);
      setTerminateReason('');
      notify('Lease diakhiri. Akses penyewa dan seluruh izin keluarga turunan dicabut otomatis.', 'success');
      refreshAll();
    },
    onError: (e: Error) => notify(e.message, 'danger'),
  });

  function onSubmitUnit(e: FormEvent) {
    e.preventDefault();
    const floorId = newUnitFloorId || buildingQuery.data?.floors[1]?.id || buildingQuery.data?.floors[0]?.id || '';
    createUnitMut.mutate({
      floorId,
      unitCode: newUnitCode.trim().toUpperCase(),
      bedroomCount: Number(newUnitBeds),
    });
  }

  function onSubmitLease(e: FormEvent) {
    e.preventDefault();
    const now = new Date();
    const ends = new Date(now.getTime() + leaseMonths * 30 * 86_400_000);
    createLeaseMut.mutate({
      unitId: leaseUnitId,
      tenantUserId: leaseTenantId,
      startsAtUtc: now.toISOString(),
      endsAtUtc: ends.toISOString(),
    });
  }

  const filteredUnits = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (unitsQuery.data ?? []).filter((u) => {
      if (!q) return true;
      return `${u.unitCode} ${u.floor.name} ${u.occupancyMode} ${u.activeLease?.tenant.fullName ?? ''}`
        .toLowerCase()
        .includes(q);
    });
    return [...list].sort((a, b) =>
      sortAsc ? a.unitCode.localeCompare(b.unitCode) : b.unitCode.localeCompare(a.unitCode),
    );
  }, [unitsQuery.data, search, sortAsc]);

  const filteredResidents = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (residentsQuery.data ?? []).filter((r) => {
      if (roleFilter !== 'ALL' && !r.roles.includes(roleFilter)) return false;
      if (!q) return true;
      return `${r.fullName} ${r.email} ${r.roles.join(' ')} ${r.activeUnits.map((u) => u.unitCode).join(' ')}`
        .toLowerCase()
        .includes(q);
    });
    return [...list].sort((a, b) =>
      sortAsc ? a.fullName.localeCompare(b.fullName) : b.fullName.localeCompare(a.fullName),
    );
  }, [residentsQuery.data, search, roleFilter, sortAsc]);

  const totalPages = Math.max(
    1,
    Math.ceil(
      (subTab === 'units' ? filteredUnits.length : subTab === 'residents' ? filteredResidents.length : (leasesQuery.data?.length ?? 0)) /
        PAGE_SIZE,
    ),
  );
  const safePage = Math.min(page, totalPages);
  const pagedUnits = filteredUnits.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const pagedResidents = filteredResidents.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const activeUnitLive =
    selectedUnit && unitsQuery.data
      ? unitsQuery.data.find((u) => u.id === selectedUnit.id) ?? selectedUnit
      : selectedUnit;

  return (
    <div className="space-y-5">
      {/* Sub-Navigation & Primary Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-xl border border-avara-border bg-white p-1 shadow-card">
          {(
            [
              ['units', `Unit & Okupansi (${unitsQuery.data?.length ?? 0})`],
              ['leases', `Kontrak Sewa (${leasesQuery.data?.length ?? 0})`],
              ['residents', `Direktori Penghuni (${residentsQuery.data?.length ?? 0})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setSubTab(key);
                setPage(1);
                setSearch('');
              }}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                subTab === key
                  ? 'bg-avara-navy text-white shadow-sm'
                  : 'text-avara-muted hover:text-avara-navy'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {subTab === 'units' && canManageUnits && (
            <button
              type="button"
              onClick={() => setShowAddUnit(true)}
              className="inline-flex h-10 items-center gap-1.5 rounded-inner bg-avara-navy px-4 text-xs font-semibold text-white transition hover:bg-avara-navy-hover"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Unit
            </button>
          )}
          {subTab === 'leases' && canManageLeases && (
            <button
              type="button"
              onClick={() => setShowAddLease(true)}
              className="inline-flex h-10 items-center gap-1.5 rounded-inner bg-avara-navy px-4 text-xs font-semibold text-white transition hover:bg-avara-navy-hover"
            >
              <Plus className="h-3.5 w-3.5" />
              Aktifkan Lease Baru
            </button>
          )}
          <button
            type="button"
            onClick={refreshAll}
            className="inline-flex h-10 items-center gap-1.5 rounded-inner border border-avara-border bg-white px-3.5 text-xs font-semibold text-avara-navy transition hover:bg-avara-subtle"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Segarkan
          </button>
        </div>
      </div>

      {/* TAB 1: UNITS */}
      {subTab === 'units' && (
        <section className="avara-surface overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-avara-border px-6 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-avara-muted" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Cari kode unit, lantai, penyewa..."
                  className="avara-input h-9 w-56 pl-8 pr-3 text-xs sm:w-64"
                />
              </div>
              <button
                type="button"
                onClick={() => setSortAsc((v) => !v)}
                className="inline-flex h-9 items-center gap-1.5 rounded-inner border border-avara-border bg-white px-3 text-xs font-semibold text-avara-navy hover:bg-avara-subtle"
              >
                <ArrowUpDown className="h-3.5 w-3.5 text-avara-gold" />
                Urutkan {sortAsc ? 'A–Z' : 'Z–A'}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {['ALL', 'TENANT_OCCUPIED', 'OWNER_OCCUPIED', 'VACANT', 'UNDER_HANDOVER'].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setOccFilter(m);
                    setPage(1);
                  }}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                    occFilter === m
                      ? 'border-avara-navy bg-avara-navy text-white'
                      : 'border-avara-border bg-avara-canvas text-avara-muted hover:border-avara-border-strong hover:text-avara-navy'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {unitsQuery.isLoading ? (
            <div className="space-y-3 p-6">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="skeleton-shimmer h-12 rounded-inner" />
              ))}
            </div>
          ) : (
            <div tabIndex={0} role="region" aria-label="Tabel daftar unit" className="avara-table-region">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-avara-border bg-avara-subtle/80 text-[11px] uppercase tracking-wider text-avara-muted">
                  <tr>
                    <th className="px-6 py-3 font-semibold">Unit &amp; Spesifikasi</th>
                    <th className="px-6 py-3 font-semibold">Lantai</th>
                    <th className="px-6 py-3 font-semibold">Occupancy Mode</th>
                    <th className="px-6 py-3 font-semibold">Anggota Aktif</th>
                    <th className="px-6 py-3 font-semibold">Penyewa Aktif</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-avara-border/70">
                  {pagedUnits.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-6 py-10 text-center text-sm text-avara-muted">
                        Tidak ada unit yang sesuai dengan pencarian atau filter.
                      </td>
                    </tr>
                  ) : (
                    pagedUnits.map((u) => (
                      <tr
                        key={u.id}
                        onClick={() => setSelectedUnit(u)}
                        className="cursor-pointer transition hover:bg-avara-canvas/80"
                      >
                        <td className="px-6 py-3.5">
                          <div className="flex items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-avara-gold-bg font-mono text-xs font-bold text-avara-navy">
                              {u.unitCode}
                            </div>
                            <div>
                              <div className="font-semibold text-avara-navy">Unit {u.unitCode}</div>
                              <div className="text-[11px] text-avara-muted">
                                {u.bedroomCount} KT · {u.areaSqm} m²
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-3.5 text-xs font-medium text-avara-ink">{u.floor.name}</td>
                        <td className="px-6 py-3.5">
                          <StatusBadge label={u.occupancyMode} tone={occupancyTone(u.occupancyMode)} />
                        </td>
                        <td className="px-6 py-3.5 font-mono text-xs tabular-nums text-avara-ink">
                          {u.activeMembersCount} orang
                        </td>
                        <td className="px-6 py-3.5 text-xs text-avara-muted">
                          {u.activeLease ? (
                            <span className="font-semibold text-avara-navy">{u.activeLease.tenant.fullName}</span>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {filteredUnits.length > PAGE_SIZE && (
            <div className="flex items-center justify-between border-t border-avara-border bg-avara-canvas/40 px-6 py-3 text-xs text-avara-muted">
              <span>
                Halaman <strong className="text-avara-navy">{safePage}</strong> dari {totalPages} ({filteredUnits.length} unit)
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-avara-border bg-white px-2.5 font-semibold text-avara-navy disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Prev
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-avara-border bg-white px-2.5 font-semibold text-avara-navy disabled:opacity-40"
                >
                  Next <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB 2: LEASES */}
      {subTab === 'leases' && (
        <section className="avara-surface overflow-hidden">
          <div className="border-b border-avara-border px-6 py-4">
            <h2 className="text-sm font-bold text-avara-navy">Kontrak Sewa Aktif &amp; Riwayat</h2>
            <p className="text-xs text-avara-muted">
              Pengakhiran lease otomatis mencabut kredensial penyewa dan seluruh izin anggota keluarga turunan secara atomik.
            </p>
          </div>
          <div tabIndex={0} role="region" aria-label="Tabel kontrak sewa" className="avara-table-region">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-avara-border bg-avara-subtle/80 text-[11px] uppercase tracking-wider text-avara-muted">
                <tr>
                  <th className="px-6 py-3 font-semibold">Unit</th>
                  <th className="px-6 py-3 font-semibold">Penyewa</th>
                  <th className="px-6 py-3 font-semibold">Periode (WIB)</th>
                  <th className="px-6 py-3 font-semibold">Status</th>
                  <th className="px-6 py-3 font-semibold">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-avara-border/70">
                {(leasesQuery.data ?? []).map((l) => (
                  <tr key={l.id} className="hover:bg-avara-canvas/60">
                    <td className="px-6 py-3.5 font-mono font-bold text-avara-navy">Unit {l.unit.unitCode}</td>
                    <td className="px-6 py-3.5">
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-avara-navy text-[11px] font-bold text-avara-gold-bg">
                          {initials(l.tenant.fullName)}
                        </div>
                        <div>
                          <div className="text-xs font-semibold text-avara-ink">{l.tenant.fullName}</div>
                          <div className="text-[11px] text-avara-muted">{l.tenant.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-3.5 font-mono text-xs tabular-nums text-avara-muted">
                      {formatJakartaDateTime(l.startsAt)} — {formatJakartaDateTime(l.endsAt)}
                    </td>
                    <td className="px-6 py-3.5">
                      <StatusBadge label={l.status} tone={l.status === 'ACTIVE' ? 'success' : 'neutral'} />
                    </td>
                    <td className="px-6 py-3.5">
                      {l.status === 'ACTIVE' && canManageLeases ? (
                        <button
                          type="button"
                          onClick={() => setTerminateTarget(l)}
                          className="rounded-lg border border-[#FBCAC5] bg-[#FEF3F2] px-3 py-1.5 text-xs font-semibold text-avara-coral transition hover:bg-red-100"
                        >
                          Akhiri Lease
                        </button>
                      ) : (
                        <span className="text-xs text-avara-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 3: RESIDENTS */}
      {subTab === 'residents' && (
        <section className="avara-surface overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-avara-border px-6 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-avara-muted" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Cari nama, email, unit..."
                  className="avara-input h-9 w-56 pl-8 pr-3 text-xs sm:w-64"
                />
              </div>
              <select
                aria-label="Filter kategori penghuni"
                value={roleFilter}
                onChange={(e) => {
                  setRoleFilter(e.target.value);
                  setPage(1);
                }}
                className="avara-input h-9 px-3 text-xs font-medium"
              >
                <option value="ALL">Semua Role / Kategori</option>
                <option value="TENANT">TENANT</option>
                <option value="UNIT_OWNER">UNIT_OWNER</option>
                <option value="FAMILY_MEMBER">FAMILY_MEMBER</option>
                <option value="BUILDING_MANAGER">BUILDING_MANAGER</option>
                <option value="SECURITY">SECURITY</option>
                <option value="RECEPTIONIST">RECEPTIONIST</option>
                <option value="TECHNICIAN">TECHNICIAN</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => setSortAsc((v) => !v)}
              className="inline-flex h-9 items-center gap-1.5 rounded-inner border border-avara-border bg-white px-3 text-xs font-semibold text-avara-navy hover:bg-avara-subtle"
            >
              <ArrowUpDown className="h-3.5 w-3.5 text-avara-gold" />
              Nama {sortAsc ? 'A–Z' : 'Z–A'}
            </button>
          </div>

          <div tabIndex={0} role="region" aria-label="Tabel direktori penghuni" className="avara-table-region">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-avara-border bg-avara-subtle/80 text-[11px] uppercase tracking-wider text-avara-muted">
                <tr>
                  <th className="px-6 py-3 font-semibold">Penghuni / Akun</th>
                  <th className="px-6 py-3 font-semibold">Kategori / Role</th>
                  <th className="px-6 py-3 font-semibold">Status Akun</th>
                  <th className="px-6 py-3 font-semibold">Unit Terhubung</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-avara-border/70">
                {pagedResidents.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-6 py-10 text-center text-sm text-avara-muted">
                      Tidak ada penghuni yang sesuai dengan filter.
                    </td>
                  </tr>
                ) : (
                  pagedResidents.map((r) => (
                    <tr key={r.id} className="hover:bg-avara-canvas/60">
                      <td className="px-6 py-3.5">
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-avara-gold-border bg-avara-gold-bg text-xs font-bold text-avara-navy">
                            {initials(r.fullName)}
                          </div>
                          <div>
                            <div className="text-xs font-bold text-avara-ink">{r.fullName}</div>
                            <div className="text-[11px] text-avara-muted">{r.email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-3.5">
                        <div className="flex flex-wrap gap-1">
                          {r.roles.map((role) => (
                            <StatusBadge key={role} label={role} tone="gold" />
                          ))}
                        </div>
                      </td>
                      <td className="px-6 py-3.5">
                        <StatusBadge
                          label={r.accountStatus}
                          tone={r.accountStatus === 'ACTIVE' ? 'success' : 'danger'}
                        />
                      </td>
                      <td className="px-6 py-3.5 text-xs text-avara-ink">
                        {r.activeUnits.length === 0 ? (
                          <span className="text-avara-muted">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {r.activeUnits.map((u) => (
                              <span
                                key={`${u.unitId}-${u.relationshipType}`}
                                className="rounded-md border border-avara-border bg-avara-canvas px-2 py-0.5 font-mono text-[11px] font-semibold text-avara-navy"
                              >
                                {u.unitCode} · {u.relationshipType}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {filteredResidents.length > PAGE_SIZE && (
            <div className="flex items-center justify-between border-t border-avara-border bg-avara-canvas/40 px-6 py-3 text-xs text-avara-muted">
              <span>
                Halaman <strong className="text-avara-navy">{safePage}</strong> dari {totalPages} ({filteredResidents.length} akun)
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-avara-border bg-white px-2.5 font-semibold text-avara-navy disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Prev
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-avara-border bg-white px-2.5 font-semibold text-avara-navy disabled:opacity-40"
                >
                  Next <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Add Unit Native Modal */}
      <AvaraDialog
        open={showAddUnit}
        onClose={() => setShowAddUnit(false)}
        title="Tambah Unit Baru"
        subtitle="Unit baru akan langsung tercatat pada registri gedung dan audit log."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={onSubmitUnit} className="space-y-4 text-xs">
          <div>
            <label className="mb-1.5 block font-semibold text-avara-navy">Lantai</label>
            <select
              value={newUnitFloorId}
              onChange={(e) => setNewUnitFloorId(e.target.value)}
              className="avara-input h-11 w-full px-3 text-sm"
            >
              {(buildingQuery.data?.floors ?? []).map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block font-semibold text-avara-navy">Kode Unit</label>
            <input
              required
              autoFocus
              placeholder="Mis. 12D"
              value={newUnitCode}
              onChange={(e) => setNewUnitCode(e.target.value)}
              className="avara-input h-11 w-full px-3.5 font-mono text-sm uppercase"
            />
          </div>
          <div>
            <label className="mb-1.5 block font-semibold text-avara-navy">Jumlah Kamar Tidur</label>
            <input
              type="number"
              min={0}
              max={10}
              value={newUnitBeds}
              onChange={(e) => setNewUnitBeds(Number(e.target.value))}
              className="avara-input h-11 w-full px-3.5 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowAddUnit(false)}
              className="h-10 rounded-inner border border-avara-border px-4 text-xs font-semibold text-avara-ink"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={createUnitMut.isPending}
              className="h-10 rounded-inner bg-avara-navy px-5 text-xs font-semibold text-white hover:bg-avara-navy-hover disabled:opacity-50"
            >
              {createUnitMut.isPending ? 'Menyimpan...' : 'Simpan Unit'}
            </button>
          </div>
        </form>
      </AvaraDialog>

      {/* Activate Lease Native Modal */}
      <AvaraDialog
        open={showAddLease}
        onClose={() => setShowAddLease(false)}
        title="Aktifkan Kontrak Sewa (Lease)"
        subtitle="Aktivasi lease mengubah status unit ke TENANT_OCCUPIED secara otomatis."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={onSubmitLease} className="space-y-4 text-xs">
          <div>
            <label className="mb-1.5 block font-semibold text-avara-navy">Pilih Unit</label>
            <select
              required
              value={leaseUnitId}
              onChange={(e) => setLeaseUnitId(e.target.value)}
              className="avara-input h-11 w-full px-3 text-sm"
            >
              <option value="">Pilih unit tersedia...</option>
              {(unitsQuery.data ?? [])
                .filter((u) => !u.activeLease)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    Unit {u.unitCode} ({u.occupancyMode})
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block font-semibold text-avara-navy">Akun Penyewa</label>
            <select
              required
              value={leaseTenantId}
              onChange={(e) => setLeaseTenantId(e.target.value)}
              className="avara-input h-11 w-full px-3 text-sm"
            >
              <option value="">Pilih akun penghuni...</option>
              {(residentsQuery.data ?? [])
                .filter((r) => r.accountStatus === 'ACTIVE')
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.fullName} ({r.email})
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block font-semibold text-avara-navy">Durasi Sewa (Bulan)</label>
            <input
              type="number"
              min={1}
              max={60}
              value={leaseMonths}
              onChange={(e) => setLeaseMonths(Number(e.target.value))}
              className="avara-input h-11 w-full px-3.5 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowAddLease(false)}
              className="h-10 rounded-inner border border-avara-border px-4 text-xs font-semibold text-avara-ink"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={createLeaseMut.isPending}
              className="h-10 rounded-inner bg-avara-navy px-5 text-xs font-semibold text-white hover:bg-avara-navy-hover disabled:opacity-50"
            >
              {createLeaseMut.isPending ? 'Mengaktifkan...' : 'Aktifkan Lease'}
            </button>
          </div>
        </form>
      </AvaraDialog>

      {/* Unit Detail Drawer */}
      <AvaraDialog
        open={Boolean(activeUnitLive)}
        onClose={() => setSelectedUnit(null)}
        variant="drawer"
        maxWidthClass="max-w-lg"
        title={activeUnitLive ? `Unit ${activeUnitLive.unitCode}` : 'Detail Unit'}
        subtitle={
          activeUnitLive
            ? `${activeUnitLive.floor.name} · ${activeUnitLive.bedroomCount} Kamar Tidur · ${activeUnitLive.areaSqm} m²`
            : undefined
        }
      >
        {activeUnitLive && (
          <div className="space-y-6">
            <div className="rounded-inner border border-avara-border bg-avara-canvas p-4">
              <div className="flex items-center gap-2 text-xs font-bold text-avara-navy">
                <Building2 className="h-4 w-4 text-avara-gold" />
                Occupancy Mode (Privasi &amp; Otoritas Unit)
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <StatusBadge
                  label={activeUnitLive.occupancyMode}
                  tone={occupancyTone(activeUnitLive.occupancyMode)}
                />
                {canManageUnits && (
                  <select
                    aria-label="Ubah Occupancy Mode"
                    value={activeUnitLive.occupancyMode}
                    onChange={(e) =>
                      updateOccupancyMut.mutate({
                        unitId: activeUnitLive.id,
                        occupancyMode: e.target.value as OccupancyMode,
                      })
                    }
                    className="avara-input h-9 px-3 text-xs font-semibold"
                  >
                    <option value="VACANT">VACANT</option>
                    <option value="OWNER_OCCUPIED">OWNER_OCCUPIED</option>
                    <option value="TENANT_OCCUPIED">TENANT_OCCUPIED</option>
                    <option value="UNDER_HANDOVER">UNDER_HANDOVER</option>
                  </select>
                )}
              </div>
            </div>

            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-avara-muted">
                Anggota Unit Aktif ({activeUnitLive.activeMembers.length})
              </h2>
              <ul className="mt-2.5 space-y-2">
                {activeUnitLive.activeMembers.map((m) => (
                  <li
                    key={m.relationshipId}
                    className="flex items-center justify-between gap-3 rounded-inner border border-avara-border bg-white px-3.5 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-avara-gold-bg text-[11px] font-bold text-avara-navy">
                        {initials(m.user.fullName)}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-avara-ink">{m.user.fullName}</div>
                        <div className="truncate text-[11px] text-avara-muted">
                          {m.user.email} · <span className="font-mono">{m.relationshipType}</span>
                        </div>
                      </div>
                    </div>
                    {canManageUnits && (
                      <button
                        type="button"
                        onClick={() => revokeRelMut.mutate(m.relationshipId)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#FBCAC5] bg-[#FEF3F2] px-2.5 py-1 text-xs font-semibold text-avara-coral hover:bg-red-100"
                      >
                        <Trash2 className="h-3 w-3" />
                        Cabut
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                inviteFamilyMut.mutate({
                  unitId: activeUnitLive.id,
                  email: inviteEmail,
                  fullName: inviteName,
                });
              }}
              className="space-y-3 rounded-inner border border-avara-border bg-avara-canvas p-4"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-avara-navy">
                <UserPlus className="h-4 w-4 text-avara-gold" />
                Undang Anggota Keluarga (Izin Terbatas)
              </div>
              <input
                type="email"
                required
                placeholder="Email anggota keluarga"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="avara-input h-10 w-full bg-white px-3 text-xs"
              />
              <input
                type="text"
                placeholder="Nama lengkap (opsional untuk akun baru)"
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                className="avara-input h-10 w-full bg-white px-3 text-xs"
              />
              <button
                type="submit"
                disabled={inviteFamilyMut.isPending}
                className="h-10 w-full rounded-inner bg-avara-navy text-xs font-semibold text-white transition hover:bg-avara-navy-hover disabled:opacity-50"
              >
                {inviteFamilyMut.isPending ? 'Memproses...' : 'Undang Anggota Keluarga'}
              </button>
            </form>

            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-avara-muted">
                Riwayat Penghuni &amp; Lease
              </h2>
              <div className="mt-2.5 space-y-2 text-xs">
                {(unitHistoryQuery.data?.relationships ?? []).map((h) => (
                  <div
                    key={h.id}
                    className="flex items-center justify-between rounded-inner border border-avara-border bg-white px-3.5 py-2.5"
                  >
                    <div>
                      <span className="font-semibold text-avara-ink">{h.user.fullName}</span>{' '}
                      <span className="font-mono text-[11px] text-avara-muted">({h.relationshipType})</span>
                    </div>
                    <StatusBadge
                      label={h.status}
                      tone={h.status === 'ACTIVE' ? 'success' : 'neutral'}
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </AvaraDialog>

      {/* Confirm Terminate Lease Native Modal (Safe Autofocus on Cancel) */}
      <AvaraDialog
        open={Boolean(terminateTarget)}
        onClose={() => setTerminateTarget(null)}
        title={terminateTarget ? `Akhiri Lease — Unit ${terminateTarget.unit.unitCode}` : 'Akhiri Lease'}
        subtitle="Tindakan ini mencabut seluruh akses penyewa & keluarga turunan secara atomik."
        maxWidthClass="max-w-md"
      >
        {terminateTarget && (
          <div className="space-y-4">
            <p className="rounded-inner border border-[#FBCAC5] bg-[#FEF3F2] p-3.5 text-xs leading-relaxed text-avara-coral">
              Penyewa <strong>{terminateTarget.tenant.fullName}</strong> beserta seluruh izin keluarga
              turunan pada Unit {terminateTarget.unit.unitCode} akan langsung kehilangan akses pintu,
              IoT, dan CCTV privat.
            </p>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-avara-navy">
                Alasan Terminasi (min. 5 karakter)
              </label>
              <textarea
                rows={3}
                required
                placeholder="Tuliskan alasan terminasi kontrak..."
                value={terminateReason}
                onChange={(e) => setTerminateReason(e.target.value)}
                className="avara-input w-full p-3 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => setTerminateTarget(null)}
                className="h-10 rounded-inner border border-avara-border px-4 text-xs font-semibold text-avara-ink"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={terminateReason.trim().length < 5 || terminateLeaseMut.isPending}
                onClick={() =>
                  terminateLeaseMut.mutate({
                    id: terminateTarget.id,
                    reason: terminateReason.trim(),
                  })
                }
                className="h-10 rounded-inner bg-avara-coral px-4 text-xs font-semibold text-white disabled:opacity-50"
              >
                {terminateLeaseMut.isPending ? 'Mencabut...' : 'Ya, Akhiri & Cabut Akses'}
              </button>
            </div>
          </div>
        )}
      </AvaraDialog>
    </div>
  );
}
