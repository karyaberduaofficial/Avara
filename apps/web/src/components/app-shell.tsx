'use client';

import type { PermissionKey, RoleCode } from '@avara/shared-types';
import {
  Building2,
  CalendarDays,
  Camera,
  ClipboardList,
  Cpu,
  CreditCard,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Package,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StatusBadge } from './status-badge';

export interface CurrentStaffUser {
  id: string;
  email: string;
  fullName: string;
  mfaEnabled?: boolean;
  roles: RoleCode[];
  permissions: PermissionKey[];
}

interface NavItemDef {
  id: string;
  label: string;
  group: 'Operasional Inti' | 'Layanan Gedung' | 'Tata Kelola & Keamanan';
  subtitle: string;
  requiredPerm?: PermissionKey;
  implemented: boolean;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItemDef[] = [
  {
    id: 'overview',
    label: 'Overview',
    group: 'Operasional Inti',
    subtitle: 'Ringkasan okupansi, perangkat IoT, dan operasional harian AVARA Residence.',
    requiredPerm: 'units:read:scoped',
    implemented: true,
    icon: LayoutDashboard,
  },
  {
    id: 'units',
    label: 'Residents & Units',
    group: 'Operasional Inti',
    subtitle: 'Manajemen unit, kontrak sewa (leases), okupansi, dan direktori penghuni.',
    requiredPerm: 'units:read:scoped',
    implemented: true,
    icon: Building2,
  },
  {
    id: 'access',
    label: 'Access Control',
    group: 'Operasional Inti',
    subtitle: 'Kredensial NFC & Dynamic QR, verifikasi pintu, serta log akses real-time.',
    requiredPerm: 'access:events:read:scoped',
    implemented: true,
    icon: KeyRound,
  },
  {
    id: 'devices',
    label: 'IoT Devices',
    group: 'Operasional Inti',
    subtitle: 'Pemantauan kesehatan MQTT gateway, status perangkat per unit, dan kontrol aman.',
    requiredPerm: 'devices:read:scoped',
    implemented: true,
    icon: Cpu,
  },
  {
    id: 'maintenance',
    label: 'Maintenance',
    group: 'Layanan Gedung',
    subtitle: 'Alur tiket keluhan, penugasan teknisi, lampiran MinIO privat, dan riwayat aset.',
    requiredPerm: 'maintenance:read:scoped',
    implemented: true,
    icon: ClipboardList,
  },
  {
    id: 'packages',
    label: 'Packages',
    group: 'Layanan Gedung',
    subtitle: 'Pencatatan paket resepsionis dan serah terima terverifikasi one-time QR.',
    requiredPerm: 'packages:read:scoped',
    implemented: true,
    icon: Package,
  },
  {
    id: 'visitors',
    label: 'Visitors',
    group: 'Layanan Gedung',
    subtitle: 'Undangan pengunjung, validasi QR berbasis area, dan catatan kehadiran.',
    requiredPerm: 'visitors:manage',
    implemented: true,
    icon: Users,
  },
  {
    id: 'facilities',
    label: 'Facilities',
    group: 'Layanan Gedung',
    subtitle: 'Katalog fasilitas properti, jadwal reservasi anti-bentrok, dan persetujuan.',
    requiredPerm: 'facilities:manage',
    implemented: true,
    icon: CalendarDays,
  },
  {
    id: 'comms',
    label: 'Comms & Emergency',
    group: 'Layanan Gedung',
    subtitle: 'Pengumuman gedung, pusat notifikasi zero-PII, dan respons insiden keamanan.',
    requiredPerm: 'announcements:read',
    implemented: true,
    icon: Megaphone,
  },
  {
    id: 'cctv',
    label: 'CCTV & Privacy',
    group: 'Tata Kelola & Keamanan',
    subtitle: 'Monitoring kamera berbasis matriks privasi (Protected Demo Footage).',
    requiredPerm: 'cctv:config:manage',
    implemented: true,
    icon: Camera,
  },
  {
    id: 'billing',
    label: 'Billing & Finance',
    group: 'Tata Kelola & Keamanan',
    subtitle: 'Invoice multi-item, pembayaran manual, dan audit webhook terverifikasi HMAC.',
    requiredPerm: 'billing:manage',
    implemented: true,
    icon: CreditCard,
  },
  {
    id: 'security',
    label: 'Roles & MFA',
    group: 'Tata Kelola & Keamanan',
    subtitle: 'Matriks role & izin akses RBAC serta pengaturan autentikasi dua faktor TOTP.',
    implemented: true,
    icon: ShieldCheck,
  },
  {
    id: 'audit',
    label: 'Audit Logs',
    group: 'Tata Kelola & Keamanan',
    subtitle: 'Rekaman kejadian keamanan dan operasional gedung secara append-only.',
    requiredPerm: 'audit:read:scoped',
    implemented: true,
    icon: ShieldAlert,
  },
];

const NAV_GROUPS: Array<NavItemDef['group']> = [
  'Operasional Inti',
  'Layanan Gedung',
  'Tata Kelola & Keamanan',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'AV';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase();
}

export interface DemoRoleItem {
  role: string;
  label: string;
  name: string;
  audience: 'WEB' | 'MOBILE';
}

export function AppShell({
  user,
  activeSection,
  onSelectSection,
  onLogout,
  loggingOut,
  demoAccounts,
  onSwitchDemoRole,
  switchingRole,
  children,
}: {
  user: CurrentStaffUser;
  activeSection: string;
  onSelectSection: (sectionId: string) => void;
  onLogout: () => void;
  loggingOut: boolean;
  demoAccounts?: DemoRoleItem[];
  onSwitchDemoRole?: (role: string) => void;
  switchingRole?: boolean;
  children: ReactNode;
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const syncOnline = () => setIsOffline(!navigator.onLine);
    syncOnline();
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    return () => {
      window.removeEventListener('online', syncOnline);
      window.removeEventListener('offline', syncOnline);
    };
  }, []);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, []);

  const visibleNav = NAV_ITEMS.filter((item) => {
    if (!item.requiredPerm) return true;
    if (user.permissions.includes(item.requiredPerm)) return true;
    if (item.requiredPerm === 'audit:read:scoped' && user.permissions.includes('audit:read:all')) return true;
    if (item.requiredPerm === 'access:events:read:scoped' && user.permissions.includes('access:events:read:all'))
      return true;
    if (item.requiredPerm === 'visitors:manage' && user.permissions.includes('visitors:verify')) return true;
    if (
      item.requiredPerm === 'facilities:manage' &&
      (user.permissions.includes('facilities:approve') || user.permissions.includes('facilities:book:self'))
    ) {
      return true;
    }
    if (
      item.requiredPerm === 'cctv:config:manage' &&
      (user.permissions.includes('cctv:view:common:scoped') || user.permissions.includes('cctv:view:private:scoped'))
    ) {
      return true;
    }
    if (item.requiredPerm === 'billing:manage' && user.permissions.includes('billing:read:self')) {
      return true;
    }
    return false;
  });

  const activeNavDef = visibleNav.find((i) => i.id === activeSection) ?? visibleNav[0];
  const matchedNav = visibleNav.filter((item) =>
    `${item.label} ${item.group} ${item.subtitle}`
      .toLowerCase()
      .includes(searchQuery.trim().toLowerCase()),
  );

  const renderSidebarNav = (closeOnSelect: boolean) => (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Navigasi Utama">
      {NAV_GROUPS.map((group) => {
        const groupItems = visibleNav.filter((i) => i.group === group);
        if (groupItems.length === 0) return null;
        return (
          <div key={group}>
            <div className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-avara-gold-accent/80">
              {group}
            </div>
            <div className="space-y-0.5">
              {groupItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectSection(item.id);
                      if (closeOnSelect) setMobileNavOpen(false);
                    }}
                    aria-current={isActive ? 'page' : undefined}
                    className={`group relative flex min-h-[40px] w-full items-center gap-3 rounded-inner px-3 py-2 text-left text-[13px] transition ${
                      isActive
                        ? 'bg-white/12 font-semibold text-white'
                        : 'font-medium text-slate-300 hover:bg-white/6 hover:text-white'
                    }`}
                  >
                    {isActive && (
                      <span
                        className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-avara-gold-accent"
                        aria-hidden="true"
                      />
                    )}
                    <Icon
                      className={`h-4 w-4 shrink-0 transition ${
                        isActive ? 'text-avara-gold-accent' : 'text-slate-400 group-hover:text-slate-200'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-avara-canvas text-avara-ink">
      {/* Desktop Enterprise Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-avara-navy-hover bg-avara-navy text-white lg:flex">
        <div className="flex items-center gap-3 border-b border-white/10 px-5 py-5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-avara-gold-accent/35 bg-white/5 text-avara-gold-accent">
            <Building2 className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-bold tracking-[0.2em] text-avara-gold-bg">AVARA</div>
            <div className="truncate text-xs font-medium text-slate-300">AVARA Residence</div>
          </div>
        </div>

        {renderSidebarNav(false)}

        <div className="border-t border-white/10 p-4 space-y-3">
          {demoAccounts && demoAccounts.length > 0 && onSwitchDemoRole && (
            <div>
              <label
                htmlFor="demo-role-switcher"
                className="mb-1 block text-[10px] font-bold uppercase tracking-[0.14em] text-avara-gold-accent"
              >
                Mode Demo · Ganti Role
              </label>
              <select
                id="demo-role-switcher"
                disabled={switchingRole}
                value={user.roles[0] ?? ''}
                onChange={(e) => {
                  if (e.target.value) onSwitchDemoRole(e.target.value);
                }}
                className="h-9 w-full rounded-inner border border-white/15 bg-avara-navy-hover px-2.5 text-xs font-semibold text-white focus:border-avara-gold-accent focus:outline-none disabled:opacity-50"
              >
                {demoAccounts.map((acc) => (
                  <option key={acc.role} value={acc.role} className="bg-avara-navy text-white">
                    {acc.label} ({acc.name})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-avara-gold-accent/40 bg-avara-navy-hover text-xs font-bold text-avara-gold-bg">
              {getInitials(user.fullName)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-white">{user.fullName}</div>
              <div className="truncate text-[11px] text-slate-300/80">{user.roles.join(' · ')}</div>
            </div>
          </div>
          <button
            type="button"
            disabled={loggingOut}
            onClick={onLogout}
            className="flex h-9 w-full items-center justify-center gap-2 rounded-inner border border-white/15 bg-white/5 px-3 text-xs font-medium text-slate-200 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            {loggingOut ? 'Mengakhiri sesi...' : 'Keluar (Revoke Sesi)'}
          </button>
        </div>
      </aside>

      {/* Main Workspace Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {isOffline && (
          <div
            role="status"
            className="flex items-center justify-center gap-2 border-b border-[#FBCAC5] bg-[#FEF3F2] px-4 py-2 text-xs font-semibold text-avara-coral"
          >
            <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
            Koneksi jaringan terputus. Data tidak diperbarui hingga kembali online.
          </div>
        )}

        <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-avara-border bg-white/90 px-4 py-3.5 backdrop-blur-md sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Buka menu navigasi"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-inner border border-avara-border bg-avara-canvas text-avara-navy transition hover:bg-avara-subtle lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold tracking-tight text-avara-navy sm:text-lg">
                {activeNavDef?.label ?? 'Overview'}
              </h1>
              <p className="hidden truncate text-xs text-avara-muted sm:block">
                {activeNavDef?.subtitle ?? 'Operasional AVARA Residence · Asia/Jakarta (WIB)'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            {/* Clean Inline Module Search (no Ctrl+K shortcut clutter) */}
            <div ref={searchBoxRef} className="relative hidden md:block">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-avara-gold"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchFocused(true);
                }}
                placeholder="Cari menu atau modul..."
                aria-label="Cari menu atau modul"
                className="avara-input h-9 w-52 pl-8 pr-3 text-xs transition focus:w-64"
              />
              {searchFocused && (
                <div className="absolute right-0 top-11 z-40 w-72 overflow-hidden rounded-xl border border-avara-border bg-white shadow-elevated">
                  <ul className="max-h-72 divide-y divide-avara-border/50 overflow-y-auto p-1.5">
                    {matchedNav.length === 0 ? (
                      <li className="px-3 py-4 text-center text-xs text-avara-muted">
                        Menu &ldquo;{searchQuery}&rdquo; tidak ditemukan.
                      </li>
                    ) : (
                      matchedNav.map((item) => {
                        const Icon = item.icon;
                        return (
                          <li key={item.id}>
                            <button
                              type="button"
                              onClick={() => {
                                onSelectSection(item.id);
                                setSearchQuery('');
                                setSearchFocused(false);
                              }}
                              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs transition hover:bg-avara-canvas"
                            >
                              <Icon className="h-3.5 w-3.5 shrink-0 text-avara-gold" />
                              <div className="min-w-0 flex-1">
                                <div className="truncate font-semibold text-avara-navy">
                                  {item.label}
                                </div>
                                <div className="truncate text-[10px] text-avara-muted">
                                  {item.group}
                                </div>
                              </div>
                            </button>
                          </li>
                        );
                      })
                    )}
                  </ul>
                </div>
              )}
            </div>
            <StatusBadge label="SIMULATED MODE" tone="info" />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 lg:p-7">{children}</main>
      </div>

      {/* Responsive Mobile & Tablet Navigation Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-avara-navy-deep/55 backdrop-blur-[2px] lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu Navigasi AVARA"
          onClick={() => setMobileNavOpen(false)}
        >
          <aside
            className="flex h-full w-72 max-w-[85vw] flex-col bg-avara-navy text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-avara-gold-accent/40 bg-white/5 text-avara-gold-accent">
                  <Building2 className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <div className="text-[11px] font-bold tracking-[0.2em] text-avara-gold-bg">
                    AVARA
                  </div>
                  <div className="text-xs text-slate-300">AVARA Residence</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Tutup menu navigasi"
                className="rounded-lg p-2 text-slate-200 hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderSidebarNav(true)}
            <div className="border-t border-white/10 p-4 space-y-2.5">
              {demoAccounts && demoAccounts.length > 0 && onSwitchDemoRole && (
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-[0.14em] text-avara-gold-accent">
                    Mode Demo · Ganti Role
                  </label>
                  <select
                    disabled={switchingRole}
                    value={user.roles[0] ?? ''}
                    onChange={(e) => {
                      if (e.target.value) {
                        onSwitchDemoRole(e.target.value);
                        setMobileNavOpen(false);
                      }
                    }}
                    className="h-10 w-full rounded-inner border border-white/15 bg-avara-navy-hover px-2.5 text-xs font-semibold text-white"
                  >
                    {demoAccounts.map((acc) => (
                      <option key={acc.role} value={acc.role} className="bg-avara-navy text-white">
                        {acc.label} ({acc.name})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="truncate text-xs font-semibold text-white">{user.fullName}</div>
              <div className="truncate text-[11px] text-slate-300">{user.roles.join(' · ')}</div>
              <button
                type="button"
                disabled={loggingOut}
                onClick={onLogout}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-inner border border-white/15 bg-white/5 px-3 text-xs font-medium text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
                {loggingOut ? 'Mengakhiri sesi...' : 'Keluar (Revoke Sesi)'}
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
