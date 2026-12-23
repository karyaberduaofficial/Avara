'use client';

import type { OccupancyMode } from '@avara/shared-types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Plus, RefreshCw, Trash2, UserPlus, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { apiRequest, formatJakartaDateTime } from '@/lib/api';
import type { CurrentStaffUser } from './app-shell';
import { StatusBadge, type BadgeTone } from './status-badge';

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

export function UnitsResidentsPanel({ user }: { user: CurrentStaffUser }) {
  const qc = useQueryClient();
  const canManageUnits = user.permissions.includes('units:manage');
  const canManageLeases = user.permissions.includes('leases:manage');

  const [subTab, setSubTab] = useState<'units' | 'leases' | 'residents'>('units');
  const [occFilter, setOccFilter] = useState<string>('ALL');
  const [selectedUnit, setSelectedUnit] = useState<UnitRow | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'danger'; msg: string } | null>(null);

  // Modals / Inline Forms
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
      setFeedback({ tone: 'success', msg: 'Unit baru berhasil ditambahkan dan dicatat ke audit log.' });
      refreshAll();
    },
    onError: (e: Error) => setFeedback({ tone: 'danger', msg: e.message }),
  });

  const updateOccupancyMut = useMutation({
    mutationFn: ({ unitId, occupancyMode }: { unitId: string; occupancyMode: OccupancyMode }) =>
      apiRequest(`/units/${unitId}`, {
        method: 'PATCH',
        body: JSON.stringify({ occupancyMode }),
      }),
    onSuccess: () => {
      setFeedback({ tone: 'success', msg: 'Status okupansi unit diperbarui.' });
      refreshAll();
    },
    onError: (e: Error) => setFeedback({ tone: 'danger', msg: e.message }),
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
      setFeedback({ tone: 'success', msg: 'Anggota keluarga berhasil ditambahkan dengan izin terbatas.' });
      refreshAll();
    },
    onError: (e: Error) => setFeedback({ tone: 'danger', msg: e.message }),
  });

  const revokeRelMut = useMutation({
    mutationFn: (relationshipId: string) =>
      apiRequest(`/unit-relationships/${relationshipId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setFeedback({ tone: 'success', msg: 'Relasi & akses turunan berhasil dicabut secara atomik.' });
      refreshAll();
    },
    onError: (e: Error) => setFeedback({ tone: 'danger', msg: e.message }),
  });

  const createLeaseMut = useMutation({
    mutationFn: (payload: { unitId: string; tenantUserId: string; startsAtUtc: string; endsAtUtc: string }) =>
      apiRequest('/leases', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => {
      setShowAddLease(false);
      setFeedback({
        tone: 'success',
        msg: 'Lease diaktifkan. Status unit otomatis berubah ke TENANT_OCCUPIED.',
      });
      refreshAll();
    },
    onError: (e: Error) => setFeedback({ tone: 'danger', msg: e.message }),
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
      setFeedback({
        tone: 'success',
        msg: 'Lease diakhiri. Akses penyewa dan seluruh izin keluarga turunan dicabut otomatis.',
      });
      refreshAll();
    },
    onError: (e: Error) => setFeedback({ tone: 'danger', msg: e.message }),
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

  const activeUnitLive =
    selectedUnit && unitsQuery.data
      ? unitsQuery.data.find((u) => u.id === selectedUnit.id) ?? selectedUnit
      : selectedUnit;

  return (
    <div className="space-y-5">
      {feedback && (
        <div
          role="status"
          className={`flex items-center justify-between rounded-lg border px-4 py-3 text-sm ${
            feedback.tone === 'success'
              ? 'border-[#ABEFC6] bg-[#ECFDF3] text-[#067647]'
              : 'border-[#FECDCA] bg-[#FEF3F2] text-[#B42318]'
          }`}
        >
          <span>{feedback.msg}</span>
          <button type="button" onClick={() => setFeedback(null)} aria-label="Tutup notifikasi">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Sub-Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-avara-border pb-3">
        <div className="flex items-center gap-2">
          {(
            [
              ['units', 'Unit & Okupansi'],
              ['leases', 'Kontrak Sewa (Leases)'],
              ['residents', 'Daftar Penghuni'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                subTab === key
                  ? 'bg-avara-navy text-white'
                  : 'border border-avara-border bg-white text-gray-700 hover:bg-avara-subtle'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {subTab === 'units' && canManageUnits && (
            <button
              type="button"
              onClick={() => setShowAddUnit((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-avara-navy px-3.5 py-2 text-xs font-semibold text-white hover:bg-avara-navy-hover"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Unit
            </button>
          )}
          {subTab === 'leases' && canManageLeases && (
            <button
              type="button"
              onClick={() => setShowAddLease((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-avara-navy px-3.5 py-2 text-xs font-semibold text-white hover:bg-avara-navy-hover"
            >
              <Plus className="h-3.5 w-3.5" />
              Aktifkan Lease Baru
            </button>
          )}
          <button
            type="button"
            onClick={refreshAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-avara-border bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-avara-subtle"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Segarkan
          </button>
        </div>
      </div>

      {/* Add Unit Form */}
      {showAddUnit && subTab === 'units' && (
        <form
          onSubmit={onSubmitUnit}
          className="grid grid-cols-1 gap-3 rounded-xl border border-avara-border bg-white p-4 sm:grid-cols-4"
        >
          <div>
            <label className="block text-xs font-semibold text-gray-700">Lantai</label>
            <select
              value={newUnitFloorId}
              onChange={(e) => setNewUnitFloorId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            >
              {(buildingQuery.data?.floors ?? []).map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700">Kode Unit</label>
            <input
              required
              placeholder="Mis. 12D"
              value={newUnitCode}
              onChange={(e) => setNewUnitCode(e.target.value)}
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700">Kamar Tidur</label>
            <input
              type="number"
              min={0}
              max={10}
              value={newUnitBeds}
              onChange={(e) => setNewUnitBeds(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex items-end gap-2">
            <button
              type="submit"
              disabled={createUnitMut.isPending}
              className="h-10 flex-1 rounded-lg bg-avara-navy text-xs font-semibold text-white"
            >
              {createUnitMut.isPending ? 'Menyimpan...' : 'Simpan Unit'}
            </button>
          </div>
        </form>
      )}

      {/* TAB 1: UNITS */}
      {subTab === 'units' && (
        <section className="rounded-xl border border-avara-border bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-avara-border px-5 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-avara-navy">
              <Building2 className="h-4 w-4" />
              Daftar Unit ({unitsQuery.data?.length ?? 0})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {['ALL', 'TENANT_OCCUPIED', 'OWNER_OCCUPIED', 'VACANT', 'UNDER_HANDOVER'].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setOccFilter(m)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                    occFilter === m
                      ? 'bg-avara-navy text-white'
                      : 'bg-avara-subtle text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {unitsQuery.isLoading ? (
            <div className="space-y-3 p-5">
              {[1, 2, 3].map((i) => (
                <div key={i} className="skeleton-shimmer h-10 rounded-lg" />
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-avara-border bg-avara-subtle text-xs uppercase text-gray-600">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Unit</th>
                    <th className="px-5 py-3 font-semibold">Lantai</th>
                    <th className="px-5 py-3 font-semibold">Occupancy Mode</th>
                    <th className="px-5 py-3 font-semibold">Anggota Aktif</th>
                    <th className="px-5 py-3 font-semibold">Lease Aktif</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-avara-border">
                  {(unitsQuery.data ?? []).map((u) => (
                    <tr
                      key={u.id}
                      onClick={() => setSelectedUnit(u)}
                      className="cursor-pointer transition hover:bg-avara-canvas"
                    >
                      <td className="px-5 py-3 font-mono font-semibold tabular-nums text-avara-navy">
                        {u.unitCode}
                      </td>
                      <td className="px-5 py-3 text-gray-700">{u.floor.name}</td>
                      <td className="px-5 py-3">
                        <StatusBadge label={u.occupancyMode} tone={occupancyTone(u.occupancyMode)} />
                      </td>
                      <td className="px-5 py-3 font-mono text-xs tabular-nums text-gray-700">
                        {u.activeMembersCount} orang
                      </td>
                      <td className="px-5 py-3 text-xs text-gray-600">
                        {u.activeLease ? u.activeLease.tenant.fullName : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* TAB 2: LEASES */}
      {subTab === 'leases' && (
        <div className="space-y-4">
          {showAddLease && (
            <form
              onSubmit={onSubmitLease}
              className="grid grid-cols-1 gap-3 rounded-xl border border-avara-border bg-white p-4 sm:grid-cols-4"
            >
              <div>
                <label className="block text-xs font-semibold text-gray-700">Unit</label>
                <select
                  required
                  value={leaseUnitId}
                  onChange={(e) => setLeaseUnitId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                >
                  <option value="">Pilih unit...</option>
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
                <label className="block text-xs font-semibold text-gray-700">Akun Penyewa</label>
                <select
                  required
                  value={leaseTenantId}
                  onChange={(e) => setLeaseTenantId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                >
                  <option value="">Pilih pengguna...</option>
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
                <label className="block text-xs font-semibold text-gray-700">Durasi (Bulan)</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={leaseMonths}
                  onChange={(e) => setLeaseMonths(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={createLeaseMut.isPending}
                  className="h-10 w-full rounded-lg bg-avara-navy text-xs font-semibold text-white"
                >
                  {createLeaseMut.isPending ? 'Mengaktifkan...' : 'Aktifkan Lease'}
                </button>
              </div>
            </form>
          )}

          <section className="rounded-xl border border-avara-border bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-avara-border bg-avara-subtle text-xs uppercase text-gray-600">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Unit</th>
                    <th className="px-5 py-3 font-semibold">Penyewa</th>
                    <th className="px-5 py-3 font-semibold">Periode (WIB)</th>
                    <th className="px-5 py-3 font-semibold">Status</th>
                    <th className="px-5 py-3 font-semibold">Tindakan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-avara-border">
                  {(leasesQuery.data ?? []).map((l) => (
                    <tr key={l.id}>
                      <td className="px-5 py-3 font-mono font-semibold text-avara-navy">
                        {l.unit.unitCode}
                      </td>
                      <td className="px-5 py-3">
                        <div className="font-medium text-gray-900">{l.tenant.fullName}</div>
                        <div className="text-xs text-gray-500">{l.tenant.email}</div>
                      </td>
                      <td className="px-5 py-3 font-mono text-xs tabular-nums text-gray-600">
                        {formatJakartaDateTime(l.startsAt)} — {formatJakartaDateTime(l.endsAt)}
                      </td>
                      <td className="px-5 py-3">
                        <StatusBadge
                          label={l.status}
                          tone={l.status === 'ACTIVE' ? 'success' : 'neutral'}
                        />
                      </td>
                      <td className="px-5 py-3">
                        {l.status === 'ACTIVE' && canManageLeases ? (
                          <button
                            type="button"
                            onClick={() => setTerminateTarget(l)}
                            className="rounded-md border border-[#FECDCA] bg-[#FEF3F2] px-2.5 py-1 text-xs font-medium text-[#B42318] hover:bg-red-100"
                          >
                            Akhiri Lease
                          </button>
                        ) : (
                          <span className="text-xs text-gray-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: RESIDENTS */}
      {subTab === 'residents' && (
        <section className="rounded-xl border border-avara-border bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-avara-border bg-avara-subtle text-xs uppercase text-gray-600">
                <tr>
                  <th className="px-5 py-3 font-semibold">Nama & Email</th>
                  <th className="px-5 py-3 font-semibold">Role</th>
                  <th className="px-5 py-3 font-semibold">Status Akun</th>
                  <th className="px-5 py-3 font-semibold">Relasi Unit Aktif</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-avara-border">
                {(residentsQuery.data ?? []).map((r) => (
                  <tr key={r.id}>
                    <td className="px-5 py-3">
                      <div className="font-medium text-gray-900">{r.fullName}</div>
                      <div className="text-xs text-gray-500">{r.email}</div>
                    </td>
                    <td className="px-5 py-3 font-mono text-xs text-avara-navy">
                      {r.roles.join(', ')}
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge
                        label={r.accountStatus}
                        tone={r.accountStatus === 'ACTIVE' ? 'success' : 'danger'}
                      />
                    </td>
                    <td className="px-5 py-3 text-xs text-gray-700">
                      {r.activeUnits.length === 0
                        ? '—'
                        : r.activeUnits
                            .map((u) => `${u.unitCode} (${u.relationshipType})`)
                            .join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* UNIT DETAIL DRAWER (Members, Occupancy Policy, Invite Family, History) */}
      {activeUnitLive && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-black/30"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedUnit(null)}
        >
          <div
            className="flex h-full w-full max-w-lg flex-col overflow-y-auto border-l border-avara-border bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-avara-border pb-4">
              <div>
                <h3 className="font-mono text-base font-bold text-avara-navy">
                  Unit {activeUnitLive.unitCode}
                </h3>
                <p className="text-xs text-gray-500">
                  {activeUnitLive.floor.name} · {activeUnitLive.bedroomCount} KT ·{' '}
                  {activeUnitLive.areaSqm} m²
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUnit(null)}
                aria-label="Tutup drawer"
                className="rounded-md p-1 text-gray-500 hover:bg-avara-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-5">
              {/* Occupancy Mode Control */}
              <div className="rounded-lg border border-avara-border bg-avara-canvas p-4">
                <div className="text-xs font-semibold text-gray-700">Occupancy Mode (ADR-003)</div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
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
                      className="rounded-md border border-gray-300 bg-white px-2.5 py-1 text-xs"
                    >
                      <option value="VACANT">VACANT</option>
                      <option value="OWNER_OCCUPIED">OWNER_OCCUPIED</option>
                      <option value="TENANT_OCCUPIED">TENANT_OCCUPIED</option>
                      <option value="UNDER_HANDOVER">UNDER_HANDOVER</option>
                    </select>
                  )}
                </div>
              </div>

              {/* Active Members */}
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-600">
                  Anggota Unit Aktif ({activeUnitLive.activeMembers.length})
                </h4>
                <ul className="mt-2 space-y-2">
                  {activeUnitLive.activeMembers.map((m) => (
                    <li
                      key={m.relationshipId}
                      className="flex items-center justify-between rounded-lg border border-avara-border px-3 py-2.5"
                    >
                      <div>
                        <div className="text-sm font-medium text-gray-900">{m.user.fullName}</div>
                        <div className="text-xs text-gray-500">
                          {m.user.email} · <span className="font-mono">{m.relationshipType}</span>
                        </div>
                      </div>
                      {canManageUnits && (
                        <button
                          type="button"
                          onClick={() => revokeRelMut.mutate(m.relationshipId)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#FECDCA] bg-[#FEF3F2] px-2 py-1 text-xs font-medium text-[#B42318]"
                        >
                          <Trash2 className="h-3 w-3" />
                          Cabut
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>

              {/* Invite Family Member */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  inviteFamilyMut.mutate({
                    unitId: activeUnitLive.id,
                    email: inviteEmail,
                    fullName: inviteName,
                  });
                }}
                className="space-y-2.5 rounded-lg border border-avara-border bg-avara-canvas p-4"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-avara-navy">
                  <UserPlus className="h-3.5 w-3.5" />
                  Tambah Anggota Keluarga (Izin Terbatas)
                </div>
                <input
                  type="email"
                  required
                  placeholder="Email anggota keluarga"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  placeholder="Nama lengkap (opsional untuk akun baru)"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={inviteFamilyMut.isPending}
                  className="w-full rounded-md bg-avara-navy py-2 text-xs font-semibold text-white"
                >
                  {inviteFamilyMut.isPending ? 'Memproses...' : 'Undang Anggota Keluarga'}
                </button>
              </form>

              {/* History */}
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-600">
                  Riwayat Penghuni & Lease (FR-RES-007)
                </h4>
                <div className="mt-2 space-y-2 text-xs">
                  {(unitHistoryQuery.data?.relationships ?? []).map((h) => (
                    <div
                      key={h.id}
                      className="flex items-center justify-between rounded-md border border-avara-border px-3 py-2"
                    >
                      <div>
                        <span className="font-medium text-gray-900">{h.user.fullName}</span>{' '}
                        <span className="font-mono text-gray-500">({h.relationshipType})</span>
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
          </div>
        </div>
      )}

      {/* Confirm Terminate Lease Modal */}
      {terminateTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-avara-border bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-[#B42318]">
              Konfirmasi Akhiri Lease — Unit {terminateTarget.unit.unitCode}
            </h3>
            <p className="mt-1 text-xs text-gray-600">
              Tindakan ini akan mencabut relasi penyewa ({terminateTarget.tenant.fullName}) beserta seluruh izin keluarga turunan secara otomatis (FR-RES-006).
            </p>
            <textarea
              rows={3}
              required
              placeholder="Tuliskan alasan terminasi lease (min. 5 karakter)..."
              value={terminateReason}
              onChange={(e) => setTerminateReason(e.target.value)}
              className="mt-3 w-full rounded-lg border border-gray-300 p-2.5 text-sm"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTerminateTarget(null)}
                className="rounded-lg border border-gray-300 px-4 py-2 text-xs font-medium text-gray-700"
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
                className="rounded-lg bg-[#B42318] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {terminateLeaseMut.isPending ? 'Mencabut...' : 'Ya, Akhiri & Cabut Akses'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
