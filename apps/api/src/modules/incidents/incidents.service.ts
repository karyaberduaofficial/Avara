import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditResult, IncidentStatus, RoleCode, TicketPriority } from '@prisma/client';
import type { CreateIncidentInput, UpdateIncidentInput } from '@avara/shared-types';
import type { AuthenticatedUser } from '../../common/decorators/auth.decorators';
import { AvaraException } from '../../common/exceptions/avara.exception';
import { ResourceScopeService } from '../../common/guards/resource-scope.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeService } from '../realtime/realtime.service';

interface RequestMeta {
  ipAddress?: string;
  requestId?: string;
}

@Injectable()
export class IncidentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resourceScope: ResourceScopeService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
  ) {}

  private isIncidentManager(user: AuthenticatedUser): boolean {
    return (
      user.roles.includes('SUPER_ADMIN') ||
      user.roles.includes('BUILDING_MANAGER') ||
      user.roles.includes('SECURITY')
    );
  }

  async listIncidents(user: AuthenticatedUser, status?: IncidentStatus) {
    const isStaff = this.isIncidentManager(user);
    return this.prisma.incident.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(!isStaff ? { reporterUserId: user.id } : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: {
        unit: { select: { id: true, unitCode: true } },
        area: { select: { id: true, code: true, name: true } },
        reporter: { select: { id: true, fullName: true, phone: true } },
        assignedSecurity: { select: { id: true, fullName: true } },
      },
    });
  }

  /**
   * FR-EMG-002 & FR-EMG-003: Resident reports security/assistance incident;
   * Security & Building Manager immediately alerted via Notification + Realtime WebSocket.
   */
  async createIncident(user: AuthenticatedUser, input: CreateIncidentInput, meta: RequestMeta) {
    const building = await this.prisma.building.findFirst();
    if (!building) {
      throw new AvaraException('NOT_FOUND', 'Data properti belum tersedia.', HttpStatus.NOT_FOUND);
    }

    if (input.unitId && !this.isIncidentManager(user)) {
      await this.resourceScope.assertUnitAccess(user, input.unitId, 'READ_SUMMARY');
    }

    const incident = await this.prisma.incident.create({
      data: {
        buildingId: building.id,
        unitId: input.unitId ?? null,
        areaId: input.areaId ?? null,
        reporterUserId: user.id,
        category: input.category,
        severity: input.severity as TicketPriority,
        locationLabel: input.locationLabel,
        description: input.description,
        status: IncidentStatus.REPORTED,
      },
      include: {
        reporter: { select: { id: true, fullName: true } },
      },
    });

    // Alert all active Security & Building Manager officers
    const responders = await this.prisma.user.findMany({
      where: {
        accountStatus: 'ACTIVE',
        deletedAt: null,
        userRoles: { some: { role: { code: { in: [RoleCode.SECURITY, RoleCode.BUILDING_MANAGER] } } } },
      },
      select: { id: true },
    });

    for (const r of responders) {
      await this.notifications.notifyUser({
        userId: r.id,
        category: 'EMERGENCY',
        title: `[INSIDEN ${incident.severity}] ${incident.category}`,
        body: `Laporan dari ${incident.reporter.fullName} di ${incident.locationLabel}: ${incident.description}`,
        lockScreenSummary: 'Laporan insiden keamanan baru di AVARA Residence. Periksa dashboard sekarang.',
        isCritical: true,
        resourceType: 'INCIDENT',
        resourceId: incident.id,
      });
    }

    this.realtime.emitIncident({
      id: incident.id,
      category: incident.category,
      severity: incident.severity,
      locationLabel: incident.locationLabel,
      status: incident.status,
      reporterName: incident.reporter.fullName,
      createdAt: incident.createdAt.toISOString(),
    });

    await this.audit.record({
      actorId: user.id,
      action: 'INCIDENT_REPORTED',
      resourceType: 'INCIDENT',
      resourceId: incident.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: {
        category: incident.category,
        severity: incident.severity,
        locationLabel: incident.locationLabel,
      },
    });

    return incident;
  }

  /**
   * FR-EMG-003: Security / Building Manager updates incident handling progress.
   */
  async updateIncident(
    user: AuthenticatedUser,
    incidentId: string,
    input: UpdateIncidentInput,
    meta: RequestMeta,
  ) {
    const incident = await this.prisma.incident.findUnique({
      where: { id: incidentId },
      include: { reporter: { select: { id: true, fullName: true } } },
    });
    if (!incident) {
      throw new AvaraException('NOT_FOUND', 'Laporan insiden tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    const updated = await this.prisma.incident.update({
      where: { id: incident.id },
      data: {
        status: input.status as IncidentStatus,
        assignedSecurityId: user.id,
        ...(input.resolutionNote !== undefined ? { resolutionNote: input.resolutionNote } : {}),
      },
      include: {
        reporter: { select: { id: true, fullName: true } },
        assignedSecurity: { select: { id: true, fullName: true } },
      },
    });

    await this.notifications.notifyUser({
      userId: incident.reporterUserId,
      category: 'EMERGENCY',
      title: `Status Insiden Diperbarui: ${updated.status}`,
      body: `Petugas ${user.fullName} memperbarui penanganan laporan "${incident.category}" menjadi ${updated.status}.${input.resolutionNote ? ` Catatan: ${input.resolutionNote}` : ''}`,
      lockScreenSummary: 'Pembaruan penanganan laporan insiden Anda dari Pos Keamanan AVARA.',
      isCritical: true,
      resourceType: 'INCIDENT',
      resourceId: incident.id,
    });

    this.realtime.emitIncident({
      id: updated.id,
      category: updated.category,
      severity: updated.severity,
      locationLabel: updated.locationLabel,
      status: updated.status,
      reporterName: updated.reporter.fullName,
      createdAt: updated.createdAt.toISOString(),
    });

    await this.audit.record({
      actorId: user.id,
      action: 'INCIDENT_UPDATED',
      resourceType: 'INCIDENT',
      resourceId: incident.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: { previousStatus: incident.status, nextStatus: updated.status },
    });

    return updated;
  }
}
