import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditResult, BookingStatus, Prisma } from '@prisma/client';
import type {
  CancelFacilityBookingInput,
  CreateFacilityBookingInput,
  CreateFacilityInput,
  ReviewFacilityBookingInput,
  UpdateFacilityInput,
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
export class FacilitiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resourceScope: ResourceScopeService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private isFacilityManager(user: AuthenticatedUser): boolean {
    return user.roles.includes('SUPER_ADMIN') || user.roles.includes('BUILDING_MANAGER');
  }

  private getJakartaMinutes(d: Date): number {
    // Asia/Jakarta is UTC+7 with no DST
    const jakartaMs = d.getTime() + 7 * 60 * 60 * 1000;
    const j = new Date(jakartaMs);
    return j.getUTCHours() * 60 + j.getUTCMinutes();
  }

  private parseTimeMinutes(hhmm: string): number {
    const [h, m] = hhmm.split(':').map(Number);
    return (h ?? 0) * 60 + (m ?? 0);
  }

  private formatFacility<T extends { id: string; imageObjectPath: string | null; updatedAt: Date }>(f: T) {
    return {
      ...f,
      hasCustomImage: Boolean(f.imageObjectPath),
      imageUrl: f.imageObjectPath ? `/facilities/${f.id}/image?v=${f.updatedAt.getTime()}` : null,
    };
  }

  async listFacilities(includeInactive = false) {
    const rows = await this.prisma.facility.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: { name: 'asc' },
      include: {
        area: { select: { id: true, code: true, name: true } },
      },
    });
    return rows.map((f) => this.formatFacility(f));
  }

  async getFacilityImage(facilityId: string) {
    const facility = await this.prisma.facility.findUnique({
      where: { id: facilityId },
      select: { id: true, imageBucket: true, imageObjectPath: true, imageMimeType: true },
    });
    if (!facility || !facility.imageBucket || !facility.imageObjectPath) {
      throw new AvaraException('NOT_FOUND', 'Foto fasilitas tidak ditemukan.', HttpStatus.NOT_FOUND);
    }
    const obj = await this.storage.downloadObjectBuffer(facility.imageBucket, facility.imageObjectPath);
    return {
      buffer: obj.buffer,
      contentType: facility.imageMimeType || obj.contentType,
    };
  }

  async createFacility(user: AuthenticatedUser, input: CreateFacilityInput, meta: RequestMeta) {
    const building = await this.prisma.building.findFirst();
    if (!building) {
      throw new AvaraException('NOT_FOUND', 'Data properti belum tersedia.', HttpStatus.NOT_FOUND);
    }

    const existing = await this.prisma.facility.findUnique({ where: { code: input.code } });
    if (existing) {
      throw new AvaraException('CONFLICT', `Fasilitas dengan kode ${input.code} sudah terdaftar.`, HttpStatus.CONFLICT);
    }

    let uploaded: { bucket: string; objectPath: string; mimeType: string } | null = null;
    if (input.image) {
      const res = await this.storage.uploadBase64PrivateObject({
        bucket: this.storage.getBuckets().maintenance,
        prefix: `facilities/${input.code.toLowerCase()}`,
        fileName: input.image.fileName,
        mimeType: input.image.mimeType,
        contentBase64: input.image.contentBase64,
      });
      uploaded = { bucket: res.bucket, objectPath: res.objectPath, mimeType: res.mimeType };
    }

    const facility = await this.prisma.facility.create({
      data: {
        buildingId: building.id,
        areaId: input.areaId ?? null,
        code: input.code,
        name: input.name,
        description: input.description ?? null,
        capacity: input.capacity,
        openTime: input.openTime,
        closeTime: input.closeTime,
        minDurationMinutes: input.minDurationMinutes,
        maxDurationMinutes: input.maxDurationMinutes,
        hourlyRateIdr: input.hourlyRateIdr,
        requiresApproval: input.requiresApproval,
        cancellationPolicy: input.cancellationPolicy,
        imageBucket: uploaded?.bucket ?? null,
        imageObjectPath: uploaded?.objectPath ?? null,
        imageMimeType: uploaded?.mimeType ?? null,
      },
    });

    await this.audit.record({
      actorId: user.id,
      action: 'FACILITY_CREATED',
      resourceType: 'FACILITY',
      resourceId: facility.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: { code: facility.code, hourlyRateIdr: facility.hourlyRateIdr, hasImage: Boolean(uploaded) },
    });

    return this.formatFacility(facility);
  }

  async updateFacility(
    user: AuthenticatedUser,
    facilityId: string,
    input: UpdateFacilityInput,
    meta: RequestMeta,
  ) {
    const existing = await this.prisma.facility.findUnique({ where: { id: facilityId } });
    if (!existing) {
      throw new AvaraException('NOT_FOUND', 'Fasilitas tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    let imageUpdate: {
      imageBucket?: string | null;
      imageObjectPath?: string | null;
      imageMimeType?: string | null;
    } = {};

    if (input.removeImage) {
      imageUpdate = { imageBucket: null, imageObjectPath: null, imageMimeType: null };
    } else if (input.image) {
      const res = await this.storage.uploadBase64PrivateObject({
        bucket: this.storage.getBuckets().maintenance,
        prefix: `facilities/${existing.code.toLowerCase()}`,
        fileName: input.image.fileName,
        mimeType: input.image.mimeType,
        contentBase64: input.image.contentBase64,
      });
      imageUpdate = {
        imageBucket: res.bucket,
        imageObjectPath: res.objectPath,
        imageMimeType: res.mimeType,
      };
    }

    const updated = await this.prisma.facility.update({
      where: { id: facilityId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.capacity !== undefined ? { capacity: input.capacity } : {}),
        ...(input.openTime !== undefined ? { openTime: input.openTime } : {}),
        ...(input.closeTime !== undefined ? { closeTime: input.closeTime } : {}),
        ...(input.minDurationMinutes !== undefined ? { minDurationMinutes: input.minDurationMinutes } : {}),
        ...(input.maxDurationMinutes !== undefined ? { maxDurationMinutes: input.maxDurationMinutes } : {}),
        ...(input.hourlyRateIdr !== undefined ? { hourlyRateIdr: input.hourlyRateIdr } : {}),
        ...(input.requiresApproval !== undefined ? { requiresApproval: input.requiresApproval } : {}),
        ...(input.cancellationPolicy !== undefined ? { cancellationPolicy: input.cancellationPolicy } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...imageUpdate,
      },
    });

    await this.audit.record({
      actorId: user.id,
      action: 'FACILITY_UPDATED',
      resourceType: 'FACILITY',
      resourceId: facilityId,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: {
        code: updated.code,
        hourlyRateIdr: updated.hourlyRateIdr,
        isActive: updated.isActive,
        imageChanged: Boolean(input.image || input.removeImage),
      },
    });

    return this.formatFacility(updated);
  }

  /**
   * FR-FAC-003: Return reserved active slots for a facility on a given YYYY-MM-DD (Asia/Jakarta).
   */
  async getAvailability(facilityId: string, dateYmd?: string) {
    const facility = await this.prisma.facility.findUnique({ where: { id: facilityId } });
    if (!facility) {
      throw new AvaraException('NOT_FOUND', 'Fasilitas tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    const baseDate = dateYmd && /^\d{4}-\d{2}-\d{2}$/.test(dateYmd)
      ? dateYmd
      : new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const dayStartUtc = new Date(`${baseDate}T00:00:00+07:00`);
    const dayEndUtc = new Date(`${baseDate}T23:59:59+07:00`);

    const reserved = await this.prisma.facilityBooking.findMany({
      where: {
        facilityId: facility.id,
        status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
        startsAt: { lt: dayEndUtc },
        endsAt: { gt: dayStartUtc },
      },
      orderBy: { startsAt: 'asc' },
      select: { id: true, startsAt: true, endsAt: true, status: true },
    });

    return {
      facility,
      dateJakarta: baseDate,
      reservedSlots: reserved,
    };
  }

  async listBookings(user: AuthenticatedUser, status?: BookingStatus) {
    const isMgr = this.isFacilityManager(user) || user.roles.includes('RECEPTIONIST');
    return this.prisma.facilityBooking.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(!isMgr
          ? { OR: [{ bookedByUserId: user.id }, { unitId: { in: user.unitIds } }] }
          : {}),
      },
      orderBy: { startsAt: 'desc' },
      include: {
        facility: { select: { id: true, code: true, name: true, hourlyRateIdr: true, requiresApproval: true } },
        unit: { select: { id: true, unitCode: true } },
        bookedBy: { select: { id: true, fullName: true, email: true } },
        reviewedBy: { select: { id: true, fullName: true } },
      },
    });
  }

  /**
   * FR-FAC-004 & FR-FAC-005:
   * - Enforces unit scope (anti-IDOR & TENANT_OCCUPIED)
   * - Validates operating hours, capacity, min/max duration
   * - Snapshots hourlyRate & totalAmount at booking creation time (immutable if facility price later changes)
   * - Protected by PostgreSQL GiST Exclusion Constraint (`23P01`) preventing ANY concurrent double-booking!
   */
  async createBooking(
    user: AuthenticatedUser,
    input: CreateFacilityBookingInput,
    meta: RequestMeta,
  ) {
    if (!this.isFacilityManager(user)) {
      await this.resourceScope.assertUnitAccess(user, input.unitId, 'PHYSICAL_ACCESS');
    }

    const facility = await this.prisma.facility.findUnique({ where: { id: input.facilityId } });
    if (!facility || !facility.isActive) {
      throw new AvaraException('NOT_FOUND', 'Fasilitas tidak ditemukan atau sedang nonaktif.', HttpStatus.NOT_FOUND);
    }

    const startsAt = new Date(input.startsAtUtc);
    const endsAt = new Date(input.endsAtUtc);
    const durationMinutes = Math.round((endsAt.getTime() - startsAt.getTime()) / 60000);

    if (durationMinutes < facility.minDurationMinutes || durationMinutes > facility.maxDurationMinutes) {
      throw new AvaraException(
        'VALIDATION_ERROR',
        `Durasi booking harus antara ${facility.minDurationMinutes}–${facility.maxDurationMinutes} menit.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    if (input.guestCount > facility.capacity) {
      throw new AvaraException(
        'VALIDATION_ERROR',
        `Jumlah peserta (${input.guestCount}) melebihi kapasitas maksimal (${facility.capacity}).`,
        HttpStatus.BAD_REQUEST,
      );
    }

    const startMin = this.getJakartaMinutes(startsAt);
    const endMin = this.getJakartaMinutes(endsAt);
    const openMin = this.parseTimeMinutes(facility.openTime);
    const closeMin = this.parseTimeMinutes(facility.closeTime);
    if (startMin < openMin || endMin > closeMin || endMin <= startMin) {
      throw new AvaraException(
        'VALIDATION_ERROR',
        `Jadwal booking harus dalam jam operasional ${facility.openTime}–${facility.closeTime} WIB pada hari yang sama.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    // Price snapshot at booking time (FR-FAC-005)
    const hourlyRateSnapshotIdr = facility.hourlyRateIdr;
    const totalAmountSnapshotIdr = Math.round((durationMinutes / 60) * hourlyRateSnapshotIdr);
    const initialStatus = facility.requiresApproval ? BookingStatus.PENDING : BookingStatus.CONFIRMED;
    const paymentStatus = totalAmountSnapshotIdr === 0 ? 'WAIVED' : 'UNPAID';

    try {
      // Serialize per-facility slot booking via PostgreSQL transaction advisory lock
      // backed by PostgreSQL GiST Exclusion Constraint (`facility_bookings_no_overlap_active`)
      const booking = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${facility.id}))`;

        const overlapping = await tx.facilityBooking.findFirst({
          where: {
            facilityId: facility.id,
            status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
            startsAt: { lt: endsAt },
            endsAt: { gt: startsAt },
          },
          select: { id: true },
        });
        if (overlapping) {
          throw new AvaraException(
            'BOOKING_CONFLICT',
            'Jadwal fasilitas yang dipilih bertabrakan dengan reservasi aktif lain (anti-overbooking).',
            HttpStatus.CONFLICT,
          );
        }

        return tx.facilityBooking.create({
          data: {
            facilityId: facility.id,
            unitId: input.unitId,
            bookedByUserId: user.id,
            startsAt,
            endsAt,
            guestCount: input.guestCount,
            status: initialStatus,
            hourlyRateSnapshotIdr,
            totalAmountSnapshotIdr,
            paymentStatus,
          },
          include: {
            facility: { select: { id: true, code: true, name: true } },
            unit: { select: { id: true, unitCode: true } },
          },
        });
      });

      await this.audit.record({
        actorId: user.id,
        action: 'FACILITY_BOOKING_CREATED',
        resourceType: 'FACILITY_BOOKING',
        resourceId: booking.id,
        result: AuditResult.SUCCESS,
        ipAddress: meta.ipAddress,
        requestId: meta.requestId,
        metadata: {
          facilityCode: facility.code,
          startsAtUtc: startsAt.toISOString(),
          endsAtUtc: endsAt.toISOString(),
          status: booking.status,
          totalAmountSnapshotIdr,
        },
      });

      return booking;
    } catch (err) {
      if (err instanceof AvaraException) {
        if (err.code === 'BOOKING_CONFLICT') {
          await this.audit.record({
            actorId: user.id,
            action: 'FACILITY_BOOKING_CONFLICT',
            resourceType: 'FACILITY',
            resourceId: facility.id,
            result: AuditResult.DENIED,
            ipAddress: meta.ipAddress,
            requestId: meta.requestId,
            metadata: { startsAtUtc: startsAt.toISOString(), endsAtUtc: endsAt.toISOString() },
          });
        }
        throw err;
      }

      // Defense-in-depth: Catch PostgreSQL GiST exclusion constraint (23P01 / P2004) or serialization conflict (P2034 / 40P01)
      const pgCode =
        err instanceof Prisma.PrismaClientKnownRequestError
          ? (err.meta?.code as string | undefined) ?? err.code
          : (err as { code?: string })?.code;
      const errMsg = err instanceof Error ? err.message : String(err);

      if (
        pgCode === '23P01' ||
        pgCode === 'P2004' ||
        pgCode === 'P2034' ||
        pgCode === '40P01' ||
        /exclusion constraint|conflicting key value|facility_bookings_no_overlap_active|23P01/i.test(errMsg)
      ) {
        await this.audit.record({
          actorId: user.id,
          action: 'FACILITY_BOOKING_CONFLICT',
          resourceType: 'FACILITY',
          resourceId: facility.id,
          result: AuditResult.DENIED,
          ipAddress: meta.ipAddress,
          requestId: meta.requestId,
          metadata: { startsAtUtc: startsAt.toISOString(), endsAtUtc: endsAt.toISOString() },
        });
        throw new AvaraException(
          'BOOKING_CONFLICT',
          'Jadwal fasilitas yang dipilih bertabrakan dengan reservasi aktif lain (anti-overbooking).',
          HttpStatus.CONFLICT,
        );
      }
      throw err;
    }
  }

  /**
   * FR-FAC-006: Resident cancels own booking (releases GiST slot immediately).
   */
  async cancelBooking(
    user: AuthenticatedUser,
    bookingId: string,
    input: CancelFacilityBookingInput,
    meta: RequestMeta,
  ) {
    const booking = await this.prisma.facilityBooking.findUnique({ where: { id: bookingId } });
    if (!booking) {
      throw new AvaraException('NOT_FOUND', 'Data booking fasilitas tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    if (!this.isFacilityManager(user) && booking.bookedByUserId !== user.id) {
      throw new AvaraException(
        'ACCESS_DENIED',
        'Anda tidak berwenang membatalkan booking fasilitas ini.',
        HttpStatus.FORBIDDEN,
      );
    }

    if (booking.status !== BookingStatus.PENDING && booking.status !== BookingStatus.CONFIRMED) {
      throw new AvaraException(
        'VALIDATION_ERROR',
        `Booking berstatus ${booking.status} tidak dapat dibatalkan.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    const updated = await this.prisma.facilityBooking.update({
      where: { id: booking.id },
      data: {
        status: BookingStatus.CANCELLED,
        cancelledAt: new Date(),
        cancelReason: input.reason,
      },
    });

    await this.audit.record({
      actorId: user.id,
      action: 'FACILITY_BOOKING_CANCELLED',
      resourceType: 'FACILITY_BOOKING',
      resourceId: booking.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: { reason: input.reason },
    });

    return updated;
  }

  /**
   * FR-FAC-007: Building Manager approves or rejects PENDING facility booking.
   */
  async reviewBooking(
    user: AuthenticatedUser,
    bookingId: string,
    input: ReviewFacilityBookingInput,
    meta: RequestMeta,
  ) {
    const booking = await this.prisma.facilityBooking.findUnique({
      where: { id: bookingId },
      include: { facility: { select: { name: true } } },
    });
    if (!booking) {
      throw new AvaraException('NOT_FOUND', 'Data booking fasilitas tidak ditemukan.', HttpStatus.NOT_FOUND);
    }
    if (booking.status !== BookingStatus.PENDING) {
      throw new AvaraException(
        'VALIDATION_ERROR',
        `Booking berstatus ${booking.status} tidak memerlukan peninjauan.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    const nextStatus = input.decision === 'APPROVE' ? BookingStatus.CONFIRMED : BookingStatus.REJECTED;
    const updated = await this.prisma.facilityBooking.update({
      where: { id: booking.id },
      data: {
        status: nextStatus,
        reviewedByUserId: user.id,
        reviewNote: input.reviewNote ?? null,
      },
    });

    await this.notifications.notifyUser({
      userId: booking.bookedByUserId,
      category: 'BOOKING',
      title: `Booking ${booking.facility.name}: ${nextStatus}`,
      body:
        input.decision === 'APPROVE'
          ? `Reservasi ${booking.facility.name} Anda telah disetujui oleh Pengelola.`
          : `Reservasi ${booking.facility.name} Anda ditolak.${input.reviewNote ? ` Catatan: ${input.reviewNote}` : ''}`,
      lockScreenSummary: 'Pembaruan status reservasi fasilitas AVARA Residence.',
      resourceType: 'FACILITY_BOOKING',
      resourceId: booking.id,
    });

    await this.audit.record({
      actorId: user.id,
      action: input.decision === 'APPROVE' ? 'FACILITY_BOOKING_APPROVED' : 'FACILITY_BOOKING_REJECTED',
      resourceType: 'FACILITY_BOOKING',
      resourceId: booking.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: { reviewNote: input.reviewNote ?? null },
    });

    return updated;
  }
}
