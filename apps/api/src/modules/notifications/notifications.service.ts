import { HttpStatus, Injectable } from '@nestjs/common';
import { AnnouncementPriority, AuditResult, RoleCode } from '@prisma/client';
import type { CreateAnnouncementInput } from '@avara/shared-types';
import type { AuthenticatedUser } from '../../common/decorators/auth.decorators';
import { AvaraException } from '../../common/exceptions/avara.exception';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RealtimeService } from '../realtime/realtime.service';
import { SimulatedPushProviderAdapter } from './push-provider.adapter';

interface RequestMeta {
  ipAddress?: string;
  requestId?: string;
}

interface NotificationPrefs {
  lockScreenHideSensitive?: boolean;
  announcements?: boolean;
  packages?: boolean;
  maintenance?: boolean;
}

const STAFF_ROLES: RoleCode[] = [
  RoleCode.SUPER_ADMIN,
  RoleCode.BUILDING_MANAGER,
  RoleCode.RECEPTIONIST,
  RoleCode.SECURITY,
  RoleCode.TECHNICIAN,
];

const RESIDENT_ROLES: RoleCode[] = [
  RoleCode.UNIT_OWNER,
  RoleCode.TENANT,
  RoleCode.FAMILY_MEMBER,
];

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
    private readonly pushAdapter: SimulatedPushProviderAdapter,
  ) {}

  private shouldDeliverByPrefs(
    prefs: NotificationPrefs | null | undefined,
    category: string,
    isCritical: boolean,
  ): boolean {
    if (isCritical || category === 'EMERGENCY') return true;
    if (!prefs) return true;
    if (category === 'ANNOUNCEMENT' && prefs.announcements === false) return false;
    if (category === 'PACKAGE' && prefs.packages === false) return false;
    if (category === 'MAINTENANCE' && prefs.maintenance === false) return false;
    return true;
  }

  /**
   * FR-NOT-003..006: Persists notification center entry, enforces user preferences for non-critical items,
   * strips PII on lock screen when lockScreenHideSensitive is enabled (default true), and pushes via adapter + WS.
   */
  async notifyUser(params: {
    userId: string;
    category: 'ANNOUNCEMENT' | 'PACKAGE' | 'MAINTENANCE' | 'VISITOR' | 'BOOKING' | 'EMERGENCY';
    title: string;
    body: string;
    lockScreenSummary: string;
    isCritical?: boolean;
    resourceType?: string;
    resourceId?: string;
  }) {
    const user = await this.prisma.user.findUnique({
      where: { id: params.userId },
      select: { id: true, accountStatus: true, notificationPrefs: true },
    });
    if (!user || user.accountStatus !== 'ACTIVE') return null;

    const prefs = (user.notificationPrefs ?? {}) as NotificationPrefs;
    const isCritical = Boolean(params.isCritical);
    if (!this.shouldDeliverByPrefs(prefs, params.category, isCritical)) {
      return null;
    }

    const hideSensitive = prefs.lockScreenHideSensitive !== false;
    const safeLockSummary = hideSensitive ? params.lockScreenSummary : params.body.slice(0, 140);

    const created = await this.prisma.notification.create({
      data: {
        userId: user.id,
        category: params.category,
        title: params.title,
        body: params.body,
        lockScreenSummary: safeLockSummary,
        isCritical,
        resourceType: params.resourceType ?? null,
        resourceId: params.resourceId ?? null,
      },
    });

    await this.pushAdapter.dispatch({
      userId: user.id,
      title: params.title,
      displayBody: safeLockSummary,
      isCritical,
      category: params.category,
      resourceType: params.resourceType,
      resourceId: params.resourceId,
    });

    this.realtime.emitNotification({
      id: created.id,
      userId: created.userId,
      category: created.category,
      title: created.title,
      lockScreenSummary: created.lockScreenSummary,
      isCritical: created.isCritical,
      resourceType: created.resourceType,
      resourceId: created.resourceId,
      createdAt: created.createdAt.toISOString(),
    });

    return created;
  }

  /**
   * Notifies active occupants of a unit while respecting TENANT_OCCUPIED privacy:
   * when TENANT_OCCUPIED, only active TENANT & FAMILY_MEMBER are notified (never leaking to owner).
   */
  async notifyUnitOccupants(
    unitId: string,
    params: {
      category: 'ANNOUNCEMENT' | 'PACKAGE' | 'MAINTENANCE' | 'VISITOR' | 'BOOKING' | 'EMERGENCY';
      title: string;
      body: string;
      lockScreenSummary: string;
      isCritical?: boolean;
      resourceType?: string;
      resourceId?: string;
    },
  ) {
    const unit = await this.prisma.unit.findUnique({
      where: { id: unitId },
      include: {
        relationships: {
          where: { status: 'ACTIVE' },
          select: { userId: true, relationshipType: true },
        },
      },
    });
    if (!unit) return [];

    const filtered =
      unit.occupancyMode === 'TENANT_OCCUPIED'
        ? unit.relationships.filter((r) => r.relationshipType !== 'UNIT_OWNER')
        : unit.relationships;

    const userIds = [...new Set(filtered.map((r) => r.userId))];
    const delivered = [];
    for (const uid of userIds) {
      const n = await this.notifyUser({ userId: uid, ...params });
      if (n) delivered.push(n);
    }
    return delivered;
  }

  async listUserNotifications(user: AuthenticatedUser, unreadOnly = false) {
    const [items, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: {
          userId: user.id,
          ...(unreadOnly ? { readAt: null } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.prisma.notification.count({
        where: { userId: user.id, readAt: null },
      }),
    ]);

    return { items, unreadCount };
  }

  async markAsRead(user: AuthenticatedUser, notificationId: string) {
    const item = await this.prisma.notification.findUnique({ where: { id: notificationId } });
    if (!item || item.userId !== user.id) {
      throw new AvaraException('NOT_FOUND', 'Notifikasi tidak ditemukan.', HttpStatus.NOT_FOUND);
    }
    if (item.readAt) return item;
    return this.prisma.notification.update({
      where: { id: item.id },
      data: { readAt: new Date() },
    });
  }

  async markAllAsRead(user: AuthenticatedUser) {
    const res = await this.prisma.notification.updateMany({
      where: { userId: user.id, readAt: null },
      data: { readAt: new Date() },
    });
    return { updatedCount: res.count };
  }

  async listAnnouncements(user: AuthenticatedUser) {
    const isStaff = user.roles.some((r) => STAFF_ROLES.includes(r as RoleCode));
    const all = await this.prisma.announcement.findMany({
      orderBy: { publishedAt: 'desc' },
      take: 50,
      include: { author: { select: { id: true, fullName: true } } },
    });

    if (isStaff) return all;

    return all.filter((a) => {
      if (a.targetScope === 'ALL' || a.targetScope === 'RESIDENTS') return true;
      if (a.targetScope === 'UNIT') {
        return a.targetUnitIds.some((uid) => user.unitIds.includes(uid));
      }
      return false;
    });
  }

  /**
   * FR-NOT-001, FR-NOT-002, FR-EMG-004: Publishes building or unit-targeted announcements
   * (including EMERGENCY broadcast that overrides non-critical notification preferences).
   */
  async publishAnnouncement(user: AuthenticatedUser, input: CreateAnnouncementInput, meta: RequestMeta) {
    const building = await this.prisma.building.findFirst();
    if (!building) {
      throw new AvaraException('NOT_FOUND', 'Data properti belum tersedia.', HttpStatus.NOT_FOUND);
    }

    if (input.targetScope === 'UNIT' && input.targetUnitIds.length === 0) {
      throw new AvaraException(
        'VALIDATION_ERROR',
        'Pilih minimal satu unit tujuan untuk pengumuman scope UNIT.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const announcement = await this.prisma.announcement.create({
      data: {
        buildingId: building.id,
        authorUserId: user.id,
        title: input.title,
        body: input.body,
        priority: input.priority as AnnouncementPriority,
        targetScope: input.targetScope,
        targetUnitIds: input.targetUnitIds,
      },
      include: { author: { select: { id: true, fullName: true } } },
    });

    const isEmergency = input.priority === 'EMERGENCY';
    const targetUserIds = new Set<string>();

    if (input.targetScope === 'UNIT') {
      const rels = await this.prisma.unitRelationship.findMany({
        where: { unitId: { in: input.targetUnitIds }, status: 'ACTIVE' },
        select: { userId: true },
      });
      rels.forEach((r) => targetUserIds.add(r.userId));
    } else {
      const roleFilter =
        input.targetScope === 'STAFF'
          ? STAFF_ROLES
          : input.targetScope === 'RESIDENTS'
            ? RESIDENT_ROLES
            : [...STAFF_ROLES, ...RESIDENT_ROLES];

      const users = await this.prisma.user.findMany({
        where: {
          accountStatus: 'ACTIVE',
          deletedAt: null,
          userRoles: { some: { role: { code: { in: roleFilter } } } },
        },
        select: { id: true },
      });
      users.forEach((u) => targetUserIds.add(u.id));
    }

    let deliveredCount = 0;
    for (const uid of targetUserIds) {
      const n = await this.notifyUser({
        userId: uid,
        category: isEmergency ? 'EMERGENCY' : 'ANNOUNCEMENT',
        title: isEmergency ? `[DARURAT] ${announcement.title}` : announcement.title,
        body: announcement.body,
        lockScreenSummary: isEmergency
          ? 'Pemberitahuan darurat dari Pengelola AVARA Residence. Buka aplikasi untuk detail.'
          : 'Pengumuman baru dari Pengelola AVARA Residence. Buka aplikasi untuk membaca.',
        isCritical: isEmergency,
        resourceType: 'ANNOUNCEMENT',
        resourceId: announcement.id,
      });
      if (n) deliveredCount += 1;
    }

    await this.audit.record({
      actorId: user.id,
      action: isEmergency ? 'EMERGENCY_ANNOUNCEMENT_PUBLISHED' : 'ANNOUNCEMENT_PUBLISHED',
      resourceType: 'ANNOUNCEMENT',
      resourceId: announcement.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: {
        priority: announcement.priority,
        targetScope: announcement.targetScope,
        deliveredCount,
      },
    });

    return { ...announcement, deliveredCount };
  }
}
