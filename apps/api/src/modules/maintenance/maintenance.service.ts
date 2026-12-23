import crypto from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AttachmentStage,
  AuditResult,
  MaintenanceTicketStatus,
  TicketPriority,
} from '@prisma/client';
import type {
  AssignMaintenanceTicketInput,
  CreateMaintenanceTicketInput,
  UpdateMaintenanceTicketInput,
  UploadAttachmentInput,
} from '@avara/shared-types';
import type { AuthenticatedUser } from '../../common/decorators/auth.decorators';
import { AvaraException } from '../../common/exceptions/avara.exception';
import { ResourceScopeService } from '../../common/guards/resource-scope.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { StorageService } from '../../common/storage/storage.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';

interface RequestMeta {
  ipAddress?: string;
  requestId?: string;
}

@Injectable()
export class MaintenanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resourceScope: ResourceScopeService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private isManager(user: AuthenticatedUser): boolean {
    return user.roles.includes('SUPER_ADMIN') || user.roles.includes('BUILDING_MANAGER');
  }

  private isTechnicianOnly(user: AuthenticatedUser): boolean {
    return user.roles.includes('TECHNICIAN') && !this.isManager(user);
  }

  private generateTicketNumber(): string {
    const now = new Date();
    const ymd = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(now.getUTCDate()).padStart(2, '0')}`;
    const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
    return `MNT-${ymd}-${rand}`;
  }

  private async assertTicketReadable(user: AuthenticatedUser, ticketId: string) {
    const ticket = await this.prisma.maintenanceTicket.findUnique({
      where: { id: ticketId },
      include: {
        unit: { select: { id: true, unitCode: true } },
        area: { select: { id: true, code: true, name: true } },
        device: { select: { id: true, deviceCode: true, name: true } },
        reporter: { select: { id: true, fullName: true, email: true } },
        closedBy: { select: { id: true, fullName: true } },
        workOrder: {
          include: {
            technician: { select: { id: true, fullName: true, email: true } },
            assignedBy: { select: { id: true, fullName: true } },
          },
        },
        updates: {
          orderBy: { createdAt: 'asc' },
          include: { actor: { select: { id: true, fullName: true } } },
        },
        attachments: {
          orderBy: { createdAt: 'asc' },
          include: { uploadedBy: { select: { id: true, fullName: true } } },
        },
      },
    });

    if (!ticket) {
      throw new AvaraException('NOT_FOUND', 'Tiket maintenance tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    if (this.isManager(user) || user.roles.includes('RECEPTIONIST') || user.roles.includes('SECURITY')) {
      return ticket;
    }

    // FR-MNT-006: Technician strictly restricted ONLY to assigned work orders
    if (this.isTechnicianOnly(user)) {
      if (ticket.workOrder?.assignedTechnicianId !== user.id) {
        throw new AvaraException(
          'ACCESS_DENIED',
          'Teknisi hanya dapat mengakses tiket/work order yang ditugaskan kepadanya (FR-MNT-006).',
          HttpStatus.FORBIDDEN,
        );
      }
      return ticket;
    }

    // Resident: allowed if reporter OR active scoped unit member
    if (ticket.reporterUserId === user.id) {
      return ticket;
    }
    if (ticket.unitId && user.unitIds.includes(ticket.unitId)) {
      return ticket;
    }

    throw new AvaraException(
      'ACCESS_DENIED',
      'Anda tidak memiliki izin melihat tiket maintenance ini.',
      HttpStatus.FORBIDDEN,
    );
  }

  async listTickets(user: AuthenticatedUser, status?: MaintenanceTicketStatus) {
    let where: Record<string, unknown> = status ? { status } : {};

    if (this.isManager(user) || user.roles.includes('RECEPTIONIST') || user.roles.includes('SECURITY')) {
      // Staff sees building tickets
    } else if (this.isTechnicianOnly(user)) {
      where = {
        ...where,
        workOrder: { assignedTechnicianId: user.id },
      };
    } else {
      where = {
        ...where,
        OR: [{ reporterUserId: user.id }, { unitId: { in: user.unitIds } }],
      };
    }

    return this.prisma.maintenanceTicket.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        unit: { select: { id: true, unitCode: true } },
        area: { select: { id: true, code: true, name: true } },
        device: { select: { id: true, deviceCode: true, name: true } },
        reporter: { select: { id: true, fullName: true } },
        workOrder: {
          include: {
            technician: { select: { id: true, fullName: true, email: true } },
          },
        },
        _count: { select: { attachments: true, updates: true } },
      },
    });
  }

  async listTechnicians() {
    return this.prisma.user.findMany({
      where: {
        accountStatus: 'ACTIVE',
        deletedAt: null,
        userRoles: { some: { role: { code: 'TECHNICIAN' } } },
      },
      select: { id: true, fullName: true, email: true, phone: true },
      orderBy: { fullName: 'asc' },
    });
  }

  async getTicketDetail(user: AuthenticatedUser, ticketId: string) {
    return this.assertTicketReadable(user, ticketId);
  }

  /**
   * FR-MNT-001, FR-MNT-002, FR-MNT-004: Create scoped maintenance ticket with unique ticketNumber.
   */
  async createTicket(
    user: AuthenticatedUser,
    input: CreateMaintenanceTicketInput,
    meta: RequestMeta,
  ) {
    const building = await this.prisma.building.findFirst();
    if (!building) {
      throw new AvaraException('NOT_FOUND', 'Data properti belum tersedia.', HttpStatus.NOT_FOUND);
    }

    const isStaff =
      this.isManager(user) ||
      user.roles.includes('RECEPTIONIST') ||
      user.roles.includes('SECURITY');

    if (input.unitId && !isStaff) {
      await this.resourceScope.assertUnitAccess(user, input.unitId, 'READ_SUMMARY');
    }

    if (input.deviceId) {
      const dev = await this.prisma.device.findUnique({ where: { id: input.deviceId } });
      if (!dev) {
        throw new AvaraException('NOT_FOUND', 'Perangkat aset tidak ditemukan.', HttpStatus.NOT_FOUND);
      }
      if (dev.unitId && !isStaff && !user.unitIds.includes(dev.unitId)) {
        throw new AvaraException(
          'ACCESS_DENIED',
          'Perangkat yang dipilih berada di luar scope unit Anda.',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const ticket = await this.prisma.maintenanceTicket.create({
      data: {
        ticketNumber: this.generateTicketNumber(),
        buildingId: building.id,
        unitId: input.unitId ?? null,
        areaId: input.areaId ?? null,
        deviceId: input.deviceId ?? null,
        reporterUserId: user.id,
        category: input.category,
        description: input.description,
        priority: input.priority as TicketPriority,
        status: MaintenanceTicketStatus.SUBMITTED,
      },
      include: {
        unit: { select: { id: true, unitCode: true } },
        device: { select: { id: true, deviceCode: true, name: true } },
        reporter: { select: { id: true, fullName: true } },
      },
    });

    await this.prisma.maintenanceUpdate.create({
      data: {
        ticketId: ticket.id,
        actorUserId: user.id,
        previousStatus: null,
        nextStatus: MaintenanceTicketStatus.SUBMITTED,
        note: 'Tiket maintenance dibuat.',
      },
    });

    await this.audit.record({
      actorId: user.id,
      action: 'MAINTENANCE_TICKET_CREATED',
      resourceType: 'MAINTENANCE_TICKET',
      resourceId: ticket.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: {
        ticketNumber: ticket.ticketNumber,
        priority: ticket.priority,
        unitId: ticket.unitId,
        deviceId: ticket.deviceId,
      },
    });

    return ticket;
  }

  /**
   * FR-MNT-005: Building Manager verifies ticket and assigns Technician work order.
   */
  async assignTicket(
    user: AuthenticatedUser,
    ticketId: string,
    input: AssignMaintenanceTicketInput,
    meta: RequestMeta,
  ) {
    const ticket = await this.prisma.maintenanceTicket.findUnique({ where: { id: ticketId } });
    if (!ticket) {
      throw new AvaraException('NOT_FOUND', 'Tiket maintenance tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    const tech = await this.prisma.user.findFirst({
      where: {
        id: input.technicianUserId,
        accountStatus: 'ACTIVE',
        userRoles: { some: { role: { code: 'TECHNICIAN' } } },
      },
      select: { id: true, fullName: true, email: true },
    });
    if (!tech) {
      throw new AvaraException(
        'VALIDATION_ERROR',
        'Teknisi tidak ditemukan atau tidak memiliki role TECHNICIAN aktif.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const workOrder = await tx.workOrder.upsert({
        where: { ticketId: ticket.id },
        update: {
          assignedTechnicianId: tech.id,
          assignedByUserId: user.id,
          scheduledAt: input.scheduledAtUtc ? new Date(input.scheduledAtUtc) : null,
          notes: input.notes ?? null,
        },
        create: {
          ticketId: ticket.id,
          assignedTechnicianId: tech.id,
          assignedByUserId: user.id,
          scheduledAt: input.scheduledAtUtc ? new Date(input.scheduledAtUtc) : null,
          notes: input.notes ?? null,
        },
      });

      const updatedTicket = await tx.maintenanceTicket.update({
        where: { id: ticket.id },
        data: { status: MaintenanceTicketStatus.ASSIGNED },
      });

      await tx.maintenanceUpdate.create({
        data: {
          ticketId: ticket.id,
          actorUserId: user.id,
          previousStatus: ticket.status,
          nextStatus: MaintenanceTicketStatus.ASSIGNED,
          note: input.notes
            ? `Ditugaskan ke teknisi ${tech.fullName}: ${input.notes}`
            : `Ditugaskan ke teknisi ${tech.fullName}.`,
        },
      });

      return { ticket: updatedTicket, workOrder, technician: tech };
    });

    await this.notifications.notifyUser({
      userId: tech.id,
      category: 'MAINTENANCE',
      title: `Work Order Baru: ${ticket.ticketNumber}`,
      body: `Anda ditugaskan menangani tiket ${ticket.ticketNumber} (${ticket.category}).`,
      lockScreenSummary: 'Anda menerima penugasan work order baru. Buka AVARA Management.',
      resourceType: 'MAINTENANCE_TICKET',
      resourceId: ticket.id,
    });

    await this.notifications.notifyUser({
      userId: ticket.reporterUserId,
      category: 'MAINTENANCE',
      title: `Tiket ${ticket.ticketNumber} Ditugaskan`,
      body: `Teknisi ${tech.fullName} telah ditugaskan untuk menangani laporan Anda.`,
      lockScreenSummary: 'Pembaruan status laporan maintenance Anda tersedia.',
      resourceType: 'MAINTENANCE_TICKET',
      resourceId: ticket.id,
    });

    await this.audit.record({
      actorId: user.id,
      action: 'MAINTENANCE_TICKET_ASSIGNED',
      resourceType: 'MAINTENANCE_TICKET',
      resourceId: ticket.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: { ticketNumber: ticket.ticketNumber, technicianId: tech.id },
    });

    return result;
  }

  /**
   * FR-MNT-006, FR-MNT-007, FR-MNT-009, FR-MNT-012:
   * Technician (only assigned) or Manager updates status, logs MaintenanceRecord for asset history,
   * and records closure confirmer on CLOSED.
   */
  async updateTicket(
    user: AuthenticatedUser,
    ticketId: string,
    input: UpdateMaintenanceTicketInput,
    meta: RequestMeta,
  ) {
    const ticket = await this.assertTicketReadable(user, ticketId);

    const isMgr = this.isManager(user);
    const isAssignedTech = ticket.workOrder?.assignedTechnicianId === user.id;
    const isReporter = ticket.reporterUserId === user.id;

    if (!isMgr && !isAssignedTech && !isReporter) {
      throw new AvaraException(
        'ACCESS_DENIED',
        'Anda tidak berwenang memperbarui tiket maintenance ini.',
        HttpStatus.FORBIDDEN,
      );
    }

    const nextStatus = (input.status as MaintenanceTicketStatus | undefined) ?? ticket.status;

    // Residents can only CANCEL (when SUBMITTED) or CLOSE (confirm resolution when RESOLVED)
    if (!isMgr && !isAssignedTech) {
      const allowedResidentTransition =
        (nextStatus === MaintenanceTicketStatus.CANCELLED && ticket.status === MaintenanceTicketStatus.SUBMITTED) ||
        (nextStatus === MaintenanceTicketStatus.CLOSED && ticket.status === MaintenanceTicketStatus.RESOLVED);
      if (input.status && !allowedResidentTransition) {
        throw new AvaraException(
          'ACCESS_DENIED',
          'Penghuni hanya dapat membatalkan tiket SUBMITTED atau mengonfirmasi penutupan tiket RESOLVED.',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const t = await tx.maintenanceTicket.update({
        where: { id: ticket.id },
        data: {
          status: nextStatus,
          ...(input.resolutionSummary ? { resolutionSummary: input.resolutionSummary } : {}),
          ...(nextStatus === MaintenanceTicketStatus.CLOSED
            ? { closedByUserId: user.id, closedAt: now }
            : {}),
        },
      });

      if (ticket.workOrder) {
        if (nextStatus === MaintenanceTicketStatus.IN_PROGRESS && !ticket.workOrder.startedAt) {
          await tx.workOrder.update({
            where: { id: ticket.workOrder.id },
            data: { startedAt: now },
          });
        }
        if (
          (nextStatus === MaintenanceTicketStatus.RESOLVED || nextStatus === MaintenanceTicketStatus.CLOSED) &&
          !ticket.workOrder.completedAt
        ) {
          await tx.workOrder.update({
            where: { id: ticket.workOrder.id },
            data: { completedAt: now },
          });
        }
      }

      await tx.maintenanceUpdate.create({
        data: {
          ticketId: ticket.id,
          actorUserId: user.id,
          previousStatus: ticket.status,
          nextStatus,
          note: input.note,
        },
      });

      // FR-MNT-009 & FR-MNT-010: Record Asset Maintenance History when resolved/closed on a device
      if (
        ticket.deviceId &&
        (nextStatus === MaintenanceTicketStatus.RESOLVED || nextStatus === MaintenanceTicketStatus.CLOSED) &&
        ticket.status !== MaintenanceTicketStatus.RESOLVED &&
        ticket.status !== MaintenanceTicketStatus.CLOSED
      ) {
        await tx.maintenanceRecord.create({
          data: {
            deviceId: ticket.deviceId,
            ticketId: ticket.id,
            technicianId: ticket.workOrder?.assignedTechnicianId ?? user.id,
            failureCategory: input.failureCategory ?? ticket.category,
            summary: input.resolutionSummary ?? input.note,
            resolvedAt: now,
          },
        });
      }

      return t;
    });

    if (ticket.reporterUserId !== user.id) {
      await this.notifications.notifyUser({
        userId: ticket.reporterUserId,
        category: 'MAINTENANCE',
        title: `Pembaruan Tiket ${ticket.ticketNumber}: ${nextStatus}`,
        body: input.note,
        lockScreenSummary: 'Terdapat pembaruan pada laporan maintenance Anda.',
        resourceType: 'MAINTENANCE_TICKET',
        resourceId: ticket.id,
      });
    }

    await this.audit.record({
      actorId: user.id,
      action:
        nextStatus === MaintenanceTicketStatus.CLOSED
          ? 'MAINTENANCE_TICKET_CLOSED'
          : 'MAINTENANCE_TICKET_UPDATED',
      resourceType: 'MAINTENANCE_TICKET',
      resourceId: ticket.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: {
        ticketNumber: ticket.ticketNumber,
        previousStatus: ticket.status,
        nextStatus,
      },
    });

    return updated;
  }

  /**
   * FR-MNT-003 & FR-MNT-008: Upload attachment (initial, before-work, after-work) to private MinIO bucket.
   */
  async uploadAttachment(
    user: AuthenticatedUser,
    ticketId: string,
    input: UploadAttachmentInput,
    meta: RequestMeta,
  ) {
    const ticket = await this.assertTicketReadable(user, ticketId);
    const buckets = this.storage.getBuckets();
    const uploaded = await this.storage.uploadBase64PrivateObject({
      bucket: buckets.maintenance,
      prefix: `tickets/${ticket.ticketNumber}`,
      fileName: input.fileName,
      mimeType: input.mimeType,
      contentBase64: input.contentBase64,
    });

    const record = await this.prisma.maintenanceAttachment.create({
      data: {
        ticketId: ticket.id,
        uploadedByUserId: user.id,
        stage: input.stage as AttachmentStage,
        bucket: uploaded.bucket,
        objectPath: uploaded.objectPath,
        fileName: input.fileName,
        mimeType: uploaded.mimeType,
        sizeBytes: uploaded.sizeBytes,
      },
    });

    await this.audit.record({
      actorId: user.id,
      action: 'MAINTENANCE_ATTACHMENT_UPLOADED',
      resourceType: 'MAINTENANCE_TICKET',
      resourceId: ticket.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: {
        attachmentId: record.id,
        stage: record.stage,
        mimeType: record.mimeType,
        sizeBytes: record.sizeBytes,
      },
    });

    return record;
  }

  async getAttachmentSignedUrl(
    user: AuthenticatedUser,
    ticketId: string,
    attachmentId: string,
  ) {
    await this.assertTicketReadable(user, ticketId);
    const att = await this.prisma.maintenanceAttachment.findFirst({
      where: { id: attachmentId, ticketId },
    });
    if (!att) {
      throw new AvaraException('NOT_FOUND', 'Lampiran tiket tidak ditemukan.', HttpStatus.NOT_FOUND);
    }
    const signed = await this.storage.createPresignedDownloadUrl(att.bucket, att.objectPath);
    return {
      attachmentId: att.id,
      fileName: att.fileName,
      mimeType: att.mimeType,
      stage: att.stage,
      ...signed,
    };
  }

  /**
   * FR-MNT-009 & FR-MNT-010: Asset Maintenance History + Failure Frequency Breakdown per Device.
   */
  async getDeviceMaintenanceHistory(user: AuthenticatedUser, deviceId: string) {
    const device = await this.prisma.device.findUnique({
      where: { id: deviceId },
      include: { unit: { select: { id: true, unitCode: true } } },
    });
    if (!device) {
      throw new AvaraException('NOT_FOUND', 'Perangkat aset tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    const isStaff =
      this.isManager(user) || user.roles.includes('TECHNICIAN') || user.roles.includes('SECURITY');
    if (!isStaff && device.unitId) {
      await this.resourceScope.assertUnitAccess(user, device.unitId, 'READ_SUMMARY');
    }

    const records = await this.prisma.maintenanceRecord.findMany({
      where: { deviceId: device.id },
      orderBy: { resolvedAt: 'desc' },
      include: {
        technician: { select: { id: true, fullName: true } },
        ticket: { select: { id: true, ticketNumber: true, priority: true, status: true } },
      },
    });

    const failureBreakdown: Record<string, number> = {};
    for (const r of records) {
      failureBreakdown[r.failureCategory] = (failureBreakdown[r.failureCategory] ?? 0) + 1;
    }

    return {
      device: {
        id: device.id,
        deviceCode: device.deviceCode,
        name: device.name,
        category: device.category,
        lifecycleStatus: device.lifecycleStatus,
        unit: device.unit,
      },
      totalRepairsCount: records.length,
      failureBreakdown,
      records,
    };
  }
}
