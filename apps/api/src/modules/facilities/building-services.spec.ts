import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../common/decorators/auth.decorators';
import { MaintenanceService } from '../maintenance/maintenance.service';
import { NotificationsService } from '../notifications/notifications.service';
import { VisitorsService } from '../visitors/visitors.service';
import { FacilitiesService } from './facilities.service';

const techUser: AuthenticatedUser = {
  id: 'tech-user-1',
  sessionId: 'sess-tech',
  email: 'technician@avara-demo.id',
  fullName: 'Hendra Gunawan',
  roles: ['TECHNICIAN'],
  permissions: ['maintenance:read:scoped', 'maintenance:workorder:update:scoped'],
  unitIds: [],
};

const securityUser: AuthenticatedUser = {
  id: 'sec-user-1',
  sessionId: 'sess-sec',
  email: 'security@avara-demo.id',
  fullName: 'Agus Setiawan',
  roles: ['SECURITY'],
  permissions: ['visitors:verify'],
  unitIds: [],
};

const tenantUser: AuthenticatedUser = {
  id: 'tenant-12a',
  sessionId: 'sess-ten',
  email: 'tenant.12a@avara-demo.id',
  fullName: 'Nadia Kusuma',
  roles: ['TENANT'],
  permissions: ['facilities:book:self'],
  unitIds: ['unit-12a'],
};

describe('Phase 5 Building Services Security & Concurrency Rules', () => {
  it('blocks Technician from accessing unassigned maintenance ticket (FR-MNT-006)', async () => {
    const prisma = {
      maintenanceTicket: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'ticket-99',
          reporterUserId: 'tenant-12a',
          unitId: 'unit-12a',
          workOrder: { assignedTechnicianId: 'other-tech-2' },
        }),
      },
    };
    const svc = new MaintenanceService(
      prisma as never,
      {} as never,
      {} as never,
      { record: vi.fn() } as never,
      { notifyUser: vi.fn() } as never,
    );

    await expect(svc.getTicketDetail(techUser, 'ticket-99')).rejects.toMatchObject({
      code: 'ACCESS_DENIED',
    });
  });

  it('denies Visitor QR scanned at Unit door when only Lobby is permitted (FR-TMP-003)', async () => {
    const now = Date.now();
    const prisma = {
      visitorToken: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'vtok-1',
          revokedAt: null,
          expiresAt: new Date(now + 3600_000),
          maxUses: 1,
          usedCount: 0,
          invitation: {
            id: 'inv-1',
            status: 'ACTIVE',
            startsAt: new Date(now - 60_000),
            endsAt: new Date(now + 3600_000),
            allowedAccessPointIds: ['ap-lobby-only'],
            unit: { id: 'unit-12a', unitCode: '12A' },
            host: { id: 'tenant-12a', fullName: 'Nadia Kusuma' },
          },
        }),
      },
      visitorEvent: { create: vi.fn() },
    };
    const audit = { record: vi.fn() };
    const svc = new VisitorsService(
      prisma as never,
      {} as never,
      audit as never,
      { notifyUser: vi.fn() } as never,
    );

    await expect(
      svc.validateVisitorQr(
        securityUser,
        { token: 'avv_sample_opaque_token_1234', accessPointId: 'ap-unit-12a' },
        {},
      ),
    ).rejects.toMatchObject({ code: 'AREA_NOT_PERMITTED' });
    expect(prisma.visitorEvent.create).toHaveBeenCalledOnce();
  });

  it('maps PostgreSQL GiST exclusion violation (23P01) to 409 BOOKING_CONFLICT (FR-FAC-004)', async () => {
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      facilityBooking: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockRejectedValue(
          Object.assign(
            new Error('conflicting key value violates exclusion constraint "facility_bookings_no_overlap_active"'),
            { code: '23P01' },
          ),
        ),
      },
    };
    const prisma = {
      facility: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'fac-1',
          code: 'FAC-BBQ-ROOF',
          isActive: true,
          capacity: 20,
          openTime: '08:00',
          closeTime: '22:00',
          minDurationMinutes: 60,
          maxDurationMinutes: 240,
          hourlyRateIdr: 200000,
          requiresApproval: false,
        }),
      },
      $transaction: vi.fn().mockImplementation(async (fn: (client: typeof tx) => unknown) => fn(tx)),
    };
    const scope = { assertUnitAccess: vi.fn().mockResolvedValue(undefined) };
    const audit = { record: vi.fn() };
    const storage = {
      getBuckets: vi.fn().mockReturnValue({ maintenance: 'avara-maintenance' }),
      uploadBase64PrivateObject: vi.fn(),
      downloadObjectBuffer: vi.fn(),
    };
    const svc = new FacilitiesService(
      prisma as never,
      scope as never,
      storage as never,
      audit as never,
      { notifyUser: vi.fn() } as never,
    );

    await expect(
      svc.createBooking(
        tenantUser,
        {
          facilityId: 'fac-1',
          unitId: 'unit-12a',
          startsAtUtc: '2026-12-25T03:00:00.000Z', // 10:00 WIB
          endsAtUtc: '2026-12-25T05:00:00.000Z', // 12:00 WIB
          guestCount: 4,
        },
        {},
      ),
    ).rejects.toMatchObject({ code: 'BOOKING_CONFLICT' });
  });

  it('strips sensitive details on lock screen notifications when lockScreenHideSensitive is true (FR-NOT-005)', async () => {
    const pushAdapter = { dispatch: vi.fn().mockResolvedValue({ delivered: true, providerRef: 'p1' }) };
    const realtime = { emitNotification: vi.fn() };
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'tenant-12a',
          accountStatus: 'ACTIVE',
          notificationPrefs: { lockScreenHideSensitive: true, packages: true },
        }),
      },
      notification: {
        create: vi.fn().mockImplementation(async ({ data }) => ({
          id: 'notif-1',
          ...data,
          createdAt: new Date(),
        })),
      },
    };
    const svc = new NotificationsService(
      prisma as never,
      { record: vi.fn() } as never,
      realtime as never,
      pushAdapter as never,
    );

    await svc.notifyUser({
      userId: 'tenant-12a',
      category: 'PACKAGE',
      title: 'Paket Masuk Unit 12A',
      body: 'Paket JNE resi RAHASIA-999 dari Bank XYZ untuk Nadia Kusuma.',
      lockScreenSummary: 'Anda memiliki paket baru di Resepsionis AVARA Residence.',
    });

    expect(pushAdapter.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        displayBody: 'Anda memiliki paket baru di Resepsionis AVARA Residence.',
      }),
    );
  });
});
