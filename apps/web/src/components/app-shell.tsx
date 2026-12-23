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
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { CommandPalette, type CommandItem } from './command-palette';
import { StatusBadge } from './status-badge';

export interface CurrentStaffUser {
  id: string;
  email: string;
  fullName: string;
  roles: RoleCode[];
  permissions: PermissionKey[];
}

interface NavItemDef {
  id: string;
  label: string;
  requiredPerm?: PermissionKey;
  implemented: boolean;
  phaseHint?: string;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItemDef[] = [
  { id: 'overview', label: 'Overview', requiredPerm: 'units:read:scoped', implemented: true, icon: LayoutDashboard },
  { id: 'units', label: 'Residents & Units', requiredPerm: 'units:read:scoped', implemented: true, icon: Building2 },
  { id: 'access', label: 'Access Control', requiredPerm: 'access:events:read:scoped', implemented: true, icon: KeyRound },
  { id: 'devices', label: 'IoT Devices', requiredPerm: 'devices:read:scoped', implemented: true, icon: Cpu },
  { id: 'maintenance', label: 'Maintenance', requiredPerm: 'maintenance:read:scoped', implemented: true, icon: ClipboardList },
  { id: 'packages', label: 'Packages', requiredPerm: 'packages:read:scoped', implemented: true, icon: Package },
  { id: 'visitors', label: 'Visitors', requiredPerm: 'visitors:manage', implemented: true, icon: Users },
  { id: 'facilities', label: 'Facilities', requiredPerm: 'facilities:manage', implemented: true, icon: CalendarDays },
  { id: 'comms', label: 'Comms & Emergency', requiredPerm: 'announcements:read', implemented: true, icon: Megaphone },
  { id: 'cctv', label: 'CCTV & Privacy', requiredPerm: 'cctv:config:manage', implemented: true, icon: Camera },
  { id: 'billing', label: 'Billing', requiredPerm: 'billing:manage', implemented: true, icon: CreditCard },
  { id: 'audit', label: 'Audit Logs', requiredPerm: 'audit:read:scoped', implemented: true, icon: ShieldAlert },
];

export function AppShell({
  user,
  activeSection,
  onSelectSection,
  onLogout,
  loggingOut,
  children,
}: {
  user: CurrentStaffUser;
  activeSection: string;
  onSelectSection: (sectionId: string) => void;
  onLogout: () => void;
  loggingOut: boolean;
  children: ReactNode;
}) {
  const [cmdOpen, setCmdOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(false);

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
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const visibleNav = NAV_ITEMS.filter((item) => {
    if (!item.requiredPerm) return true;
    if (user.permissions.includes(item.requiredPerm)) return true;
    if (item.requiredPerm === 'audit:read:scoped' && user.permissions.includes('audit:read:all')) return true;
    if (item.requiredPerm === 'access:events:read:scoped' && user.permissions.includes('access:events:read:all')) return true;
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

  const commandItems: CommandItem[] = visibleNav.map((item) => ({
    id: item.id,
    label: item.label,
    category: item.implemented ? 'Modul Aktif' : `Terjadwal (${item.phaseHint})`,
    available: item.implemented,
    onSelect: () => onSelectSection(item.id),
  }));

  return (
    <div className="flex min-h-screen bg-avara-canvas">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-avara-border bg-avara-navy text-white lg:flex">
        <div className="border-b border-white/10 px-5 py-5">
          <div className="text-[11px] font-semibold tracking-widest text-[#E6D6B3]">
            AVARA MANAGEMENT
          </div>
          <div className="mt-1 text-sm font-semibold text-white">AVARA Residence</div>
          <div className="mt-1 text-xs text-slate-300">{user.roles.join(' · ')}</div>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Navigasi Utama">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                disabled={!item.implemented}
                onClick={() => onSelectSection(item.id)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm transition ${
                  isActive
                    ? 'bg-white/15 font-semibold text-white'
                    : item.implemented
                      ? 'text-slate-200 hover:bg-white/10'
                      : 'cursor-not-allowed text-slate-400/75'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {item.label}
                </span>
                {!item.implemented && item.phaseHint && (
                  <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                    {item.phaseHint}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4">
          <div className="truncate text-xs font-medium text-white">{user.fullName}</div>
          <div className="truncate text-[11px] text-slate-300">{user.email}</div>
          <button
            type="button"
            disabled={loggingOut}
            onClick={onLogout}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white transition hover:bg-white/10 disabled:opacity-50"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            {loggingOut ? 'Mengakhiri sesi...' : 'Keluar (Revoke Sesi)'}
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {isOffline && (
          <div
            role="status"
            className="flex items-center justify-center gap-2 bg-[#FEF3F2] px-4 py-2 text-xs font-medium text-[#B42318]"
          >
            <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
            Koneksi jaringan terputus. Data tidak diperbarui hingga kembali online.
          </div>
        )}

        <header className="flex items-center justify-between gap-3 border-b border-avara-border bg-white px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Buka menu navigasi"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-avara-border text-avara-navy hover:bg-avara-subtle lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold text-avara-navy sm:text-base">
              {activeSection === 'audit'
                ? 'Append-Only Audit Logs'
                : activeSection === 'units'
                  ? 'Residents, Units & Leases'
                  : activeSection === 'access'
                    ? 'Smart Access Control & Live Events'
                    : activeSection === 'devices'
                      ? 'IoT Devices & MQTT Simulator Monitor'
                      : activeSection === 'maintenance'
                        ? 'Maintenance Tickets & Work Orders'
                        : activeSection === 'packages'
                          ? 'Package Management & One-Time QR Pickup'
                          : activeSection === 'visitors'
                            ? 'Visitor Management & Security Verification'
                            : activeSection === 'facilities'
                              ? 'Facility Registry & Concurrency-Safe Booking'
                              : activeSection === 'comms'
                                ? 'Announcements, Notifications & Emergency Incidents'
                                : activeSection === 'cctv'
                                  ? 'CCTV Privacy Engine (Protected Demo Mode)'
                                  : activeSection === 'billing'
                                    ? 'Billing, Invoices & Verified Webhook Logs'
                                    : 'Operations Overview'}
            </h1>
            <p className="truncate text-xs text-gray-500">
              Zona waktu properti: Asia/Jakarta (WIB) · Backend RBAC Enforcement Aktif
            </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="hidden items-center gap-2 rounded-lg border border-avara-border bg-avara-subtle px-3 py-1.5 text-xs text-gray-600 transition hover:border-gray-300 sm:flex"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Cari perintah...</span>
              <kbd className="rounded border border-gray-300 bg-white px-1.5 py-0.5 font-mono text-[10px]">
                Ctrl+K
              </kbd>
            </button>
            <StatusBadge label="SIMULATED MODE" tone="info" />
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6">{children}</main>
      </div>

      {/* Responsive Mobile & Tablet Navigation Drawer (375px & 768px) */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-black/40 lg:hidden"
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
              <div>
                <div className="text-[11px] font-semibold tracking-widest text-[#E6D6B3]">
                  AVARA MANAGEMENT
                </div>
                <div className="text-sm font-semibold text-white">AVARA Residence</div>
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
            <nav className="flex-1 space-y-1 overflow-y-auto p-3">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!item.implemented}
                    onClick={() => {
                      onSelectSection(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm ${
                      isActive ? 'bg-white/15 font-semibold text-white' : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-white/10 p-4">
              <div className="truncate text-xs font-medium">{user.fullName}</div>
              <button
                type="button"
                disabled={loggingOut}
                onClick={onLogout}
                className="mt-2 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
                Keluar (Revoke Sesi)
              </button>
            </div>
          </aside>
        </div>
      )}

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} items={commandItems} />
    </div>
  );
}
