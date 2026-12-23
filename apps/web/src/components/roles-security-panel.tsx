'use client';

import { ROLE_PERMISSIONS_BASELINE, type RoleCode } from '@avara/shared-types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, KeyRound, Lock, ShieldCheck, Smartphone } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { apiRequest } from '@/lib/api';
import type { CurrentStaffUser } from './app-shell';
import { StatusBadge } from './status-badge';
import { useToast } from './toast-provider';

const ROLE_LABELS: Record<RoleCode, { title: string; scope: string }> = {
  SUPER_ADMIN: {
    title: 'Super Admin',
    scope: 'Tata kelola lintas gedung, konfigurasi kebijakan, audit penuh — tanpa akses CCTV privat unit.',
  },
  BUILDING_MANAGER: {
    title: 'Building Manager',
    scope: 'Operasional harian, unit & lease, persetujuan fasilitas/rekaman, billing — tanpa akses CCTV privat unit.',
  },
  SECURITY: {
    title: 'Security Officer',
    scope: 'Monitoring akses pintu, verifikasi QR pengunjung area lobby, insiden keamanan, CCTV area umum.',
  },
  RECEPTIONIST: {
    title: 'Receptionist / Front Desk',
    scope: 'Pencatatan paket masuk, verifikasi QR pickup one-time, dan direktori penghuni.',
  },
  TECHNICIAN: {
    title: 'Building Technician',
    scope: 'Isolasi ketat: hanya melihat & memperbarui work order maintenance yang ditugaskan kepadanya.',
  },
  UNIT_OWNER: {
    title: 'Unit Owner',
    scope: 'Akses penuh saat OWNER_OCCUPIED; dibatasi otomatis dari pintu/IoT/CCTV saat TENANT_OCCUPIED.',
  },
  TENANT: {
    title: 'Tenant (Penghuni Sewa)',
    scope: 'Kontrol penuh unit aktif selama lease berjalan; seluruh izin dicabut atomik saat lease berakhir.',
  },
  FAMILY_MEMBER: {
    title: 'Family Member',
    scope: 'Akses turunan terbatas dari penghuni utama (pintu, kontrol ruangan, paket) tanpa otoritas lease.',
  },
  GUEST: {
    title: 'Temporary Visitor / Guest',
    scope: 'QR berbatas waktu & kuota hanya pada titik akses lobby yang disetujui eksplisit (tanpa login penuh).',
  },
};

export function RolesSecurityPanel({ user }: { user: CurrentStaffUser }) {
  const qc = useQueryClient();
  const { notify } = useToast();
  const [selectedRole, setSelectedRole] = useState<RoleCode>(user.roles[0] ?? 'BUILDING_MANAGER');
  const [setupData, setSetupData] = useState<{ base32Seed: string; otpAuthUri: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');

  const setupMut = useMutation({
    mutationFn: () =>
      apiRequest<{ mfaEnabled: boolean; base32Seed: string; otpAuthUri: string }>('/auth/mfa/setup', {
        method: 'POST',
        body: '{}',
      }),
    onSuccess: (res) => {
      setSetupData({ base32Seed: res.base32Seed, otpAuthUri: res.otpAuthUri });
      notify('Seed TOTP MFA berhasil dibuat. Masukkan 6 digit kode dari Authenticator untuk mengaktifkan.', 'info');
    },
    onError: (e: Error) => notify(e.message, 'danger'),
  });

  const enableMut = useMutation({
    mutationFn: (code: string) =>
      apiRequest('/auth/mfa/enable', {
        method: 'POST',
        body: JSON.stringify({ code }),
      }),
    onSuccess: () => {
      setSetupData(null);
      setTotpCode('');
      notify('MFA TOTP (RFC 6238) berhasil diaktifkan pada akun Anda.', 'success');
      void qc.invalidateQueries({ queryKey: ['auth-me'] });
    },
    onError: (e: Error) => notify(e.message, 'danger'),
  });

  const disableMut = useMutation({
    mutationFn: (code: string) =>
      apiRequest('/auth/mfa/disable', {
        method: 'POST',
        body: JSON.stringify({ code }),
      }),
    onSuccess: () => {
      setTotpCode('');
      notify('MFA TOTP telah dinonaktifkan pada akun Anda.', 'info');
      void qc.invalidateQueries({ queryKey: ['auth-me'] });
    },
    onError: (e: Error) => notify(e.message, 'danger'),
  });

  function handleMfaSubmit(e: FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(totpCode.trim())) {
      notify('Kode TOTP wajib 6 digit angka.', 'danger');
      return;
    }
    if (user.mfaEnabled) {
      disableMut.mutate(totpCode.trim());
    } else {
      enableMut.mutate(totpCode.trim());
    }
  }

  const allRoles = Object.keys(ROLE_PERMISSIONS_BASELINE) as RoleCode[];
  const activePerms = ROLE_PERMISSIONS_BASELINE[selectedRole] ?? [];

  return (
    <div className="space-y-6">
      {/* Top 2-Column Governance Header: Account MFA + Active Role Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="avara-surface p-6 lg:col-span-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-avara-gold-bg text-avara-gold">
                <Smartphone className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-avara-navy">Autentikasi Dua Faktor (TOTP MFA)</h2>
                <p className="text-xs text-avara-muted">Standar RFC 6238 · Google Authenticator / Authy</p>
              </div>
            </div>
            <StatusBadge
              label={user.mfaEnabled ? 'MFA AKTIF' : 'BELUM AKTIF'}
              tone={user.mfaEnabled ? 'success' : 'warning'}
            />
          </div>

          <div className="mt-4 rounded-inner border border-avara-border bg-avara-canvas p-4 text-xs leading-relaxed text-avara-muted">
            Akun aktif: <strong className="text-avara-navy">{user.fullName}</strong> ({user.email}).
            Pengelola dan administrator disarankan mengaktifkan TOTP MFA untuk verifikasi aksi sensitif.
          </div>

          {!user.mfaEnabled && !setupData && (
            <button
              type="button"
              disabled={setupMut.isPending}
              onClick={() => setupMut.mutate()}
              className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-inner bg-avara-navy px-4 text-xs font-semibold text-white transition hover:bg-avara-navy-hover disabled:opacity-60"
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              {setupMut.isPending ? 'Menyiapkan Seed TOTP...' : 'Inisiasi Setup TOTP MFA'}
            </button>
          )}

          {setupData && !user.mfaEnabled && (
            <div className="mt-4 space-y-3 rounded-inner border border-avara-gold-border bg-avara-gold-bg/50 p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-avara-gold">
                Langkah 1 — Daftarkan Seed ke Authenticator
              </div>
              <div className="break-all rounded-lg border border-avara-border bg-white px-3 py-2 font-mono text-xs font-semibold text-avara-navy">
                {setupData.base32Seed}
              </div>
              <div className="break-all font-mono text-[10px] text-avara-muted">{setupData.otpAuthUri}</div>
            </div>
          )}

          {(setupData || user.mfaEnabled) && (
            <form onSubmit={handleMfaSubmit} className="mt-4 space-y-3">
              <div>
                <label htmlFor="mfa-code" className="block text-xs font-semibold text-avara-navy">
                  {user.mfaEnabled ? 'Kode TOTP untuk Nonaktifkan MFA' : 'Langkah 2 — Masukkan Kode 6 Digit'}
                </label>
                <input
                  id="mfa-code"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="000000"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                  className="avara-input mt-1.5 h-11 w-full px-3.5 font-mono text-base tracking-[0.35em] tabular-nums"
                />
              </div>
              <button
                type="submit"
                disabled={enableMut.isPending || disableMut.isPending}
                className={`h-11 w-full rounded-inner px-4 text-xs font-semibold text-white transition disabled:opacity-50 ${
                  user.mfaEnabled
                    ? 'bg-avara-coral hover:opacity-95'
                    : 'bg-avara-sage hover:opacity-95'
                }`}
              >
                {user.mfaEnabled ? 'Nonaktifkan TOTP MFA' : 'Verifikasi & Aktifkan MFA'}
              </button>
            </form>
          )}
        </section>

        <section className="avara-surface p-6 lg:col-span-7">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-avara-navy text-avara-gold-accent">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-avara-navy">Izin Aktif Akun Anda</h2>
              <p className="text-xs text-avara-muted">
                Seluruh batasan endpoint dipaksakan di server melalui 5-Layer Resource Scope Engine.
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {user.roles.map((r) => (
              <StatusBadge key={r} label={r} tone="gold" />
            ))}
            <StatusBadge label={`${user.permissions.length} Izin Aktif`} tone="info" />
          </div>

          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {user.permissions.map((perm) => (
              <div
                key={perm}
                className="flex items-center gap-2 rounded-inner border border-avara-border bg-avara-canvas px-3 py-2 font-mono text-[11px] font-medium text-avara-navy"
              >
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-avara-sage" aria-hidden="true" />
                <span className="truncate">{perm}</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Interactive 9-Role Permission Matrix Explorer */}
      <section className="avara-surface overflow-hidden">
        <div className="border-b border-avara-border px-6 py-4">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-avara-gold" aria-hidden="true" />
            <h2 className="text-sm font-bold text-avara-navy">
              Matriks Role &amp; Batasan Hak Akses (RBAC 9-Role Policy)
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-avara-muted">
            Pilih role untuk memeriksa daftar izin resmi dan kebijakan privasi yang berlaku pada sistem AVARA.
          </p>
        </div>

        <div className="grid grid-cols-1 divide-y divide-avara-border lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          <div className="space-y-1 p-3 lg:col-span-4">
            {allRoles.map((role) => {
              const active = selectedRole === role;
              const isMine = user.roles.includes(role);
              return (
                <button
                  key={role}
                  type="button"
                  onClick={() => setSelectedRole(role)}
                  className={`flex w-full items-center justify-between rounded-inner px-3.5 py-2.5 text-left transition ${
                    active
                      ? 'bg-avara-navy text-white'
                      : 'text-avara-ink hover:bg-avara-canvas'
                  }`}
                >
                  <div>
                    <div className="text-xs font-bold">{ROLE_LABELS[role].title}</div>
                    <div className={`font-mono text-[10px] ${active ? 'text-avara-gold-bg' : 'text-avara-muted'}`}>
                      {role}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {isMine && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          active ? 'bg-avara-gold-accent text-avara-navy' : 'bg-avara-gold-bg text-avara-gold'
                        }`}
                      >
                        Anda
                      </span>
                    )}
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        active ? 'text-slate-200' : 'text-avara-muted'
                      }`}
                    >
                      {ROLE_PERMISSIONS_BASELINE[role].length}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="p-6 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-avara-navy">{ROLE_LABELS[selectedRole].title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-avara-muted">
                  {ROLE_LABELS[selectedRole].scope}
                </p>
              </div>
              <StatusBadge label={`${activePerms.length} Permissions`} tone="gold" />
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              {activePerms.map((p) => (
                <span
                  key={p}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-avara-border bg-avara-canvas px-3 py-1.5 font-mono text-[11px] font-medium text-avara-navy"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-avara-gold" aria-hidden="true" />
                  {p}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
