import { z } from 'zod';
import {
  OCCUPANCY_MODES,
  PRIVACY_ZONES,
  TICKET_PRIORITIES,
  UNIT_STATUSES,
  VISITOR_TYPES,
} from './enums.js';

export const loginSchema = z.object({
  email: z.string().trim().email('Format email tidak valid').max(255),
  password: z.string().min(8, 'Password minimal 8 karakter').max(128),
});

export const issueQrSchema = z.object({
  accessPointId: z.string().uuid('accessPointId harus UUID valid'),
  unitId: z.string().uuid('unitId harus UUID valid').optional(),
  purpose: z.enum(['RESIDENT_ENTRY', 'VISITOR_ENTRY', 'STAFF_ENTRY']),
});

export const validateQrSchema = z.object({
  token: z.string().min(16, 'Token QR tidak valid').max(512),
  accessPointId: z.string().uuid('accessPointId harus UUID valid'),
  controllerDeviceId: z.string().uuid('controllerDeviceId harus UUID valid'),
});

export const deviceCommandSchema = z.object({
  command: z.string().trim().min(2).max(64),
  payload: z.record(z.unknown()).default({}),
  idempotencyKey: z.string().trim().min(8).max(128),
});

export const emergencyAccessSchema = z.object({
  accessPointId: z.string().uuid('accessPointId harus UUID valid'),
  reason: z.string().trim().min(10, 'Alasan emergency access wajib minimal 10 karakter').max(500),
  durationSeconds: z.number().int().min(5).max(300).default(30),
});

/**
 * Enforces FR-CCTV-006 at schema validation layer as well as backend service layer:
 * Cameras in PROHIBITED_PRIVATE zones (toilets, locker rooms, etc.) can never be registered.
 */
export const createCameraSchema = z
  .object({
    deviceId: z.string().uuid(),
    cameraName: z.string().trim().min(2).max(120),
    privacyZone: z.enum(PRIVACY_ZONES),
    ownerUnitId: z.string().uuid().nullable().optional(),
    areaId: z.string().uuid().nullable().optional(),
    streamSourceRef: z.string().trim().min(3).max(512),
  })
  .refine((data) => data.privacyZone !== 'PROHIBITED_PRIVATE', {
    message: 'Kamera pada zona PROHIBITED_PRIVATE dilarang didaftarkan (FR-CCTV-006).',
    path: ['privacyZone'],
  });

export const createMaintenanceTicketSchema = z.object({
  unitId: z.string().uuid().optional(),
  areaId: z.string().uuid().optional(),
  deviceId: z.string().uuid().optional(),
  category: z.string().trim().min(2).max(64),
  description: z.string().trim().min(10).max(2000),
  priority: z.enum(TICKET_PRIORITIES).default('MEDIUM'),
});

export const createVisitorInvitationSchema = z
  .object({
    unitId: z.string().uuid(),
    visitorName: z.string().trim().min(2).max(120),
    visitorContact: z.string().trim().min(6).max(64),
    visitorType: z.enum(VISITOR_TYPES).default('GUEST'),
    allowedAccessPointIds: z.array(z.string().uuid()).min(1),
    startsAtUtc: z.string().datetime(),
    endsAtUtc: z.string().datetime(),
    maxUses: z.number().int().min(1).max(20).default(1),
  })
  .refine((data) => new Date(data.endsAtUtc).getTime() > new Date(data.startsAtUtc).getTime(), {
    message: 'Waktu berakhir kunjungan harus setelah waktu mulai.',
    path: ['endsAtUtc'],
  });

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2, 'Nama minimal 2 karakter').max(120).optional(),
  phone: z.string().trim().min(8, 'Nomor telepon minimal 8 digit').max(24).optional(),
  notificationPrefs: z
    .object({
      lockScreenHideSensitive: z.boolean().optional(),
      announcements: z.boolean().optional(),
      packages: z.boolean().optional(),
      maintenance: z.boolean().optional(),
    })
    .optional(),
});

export const createUnitSchema = z.object({
  floorId: z.string().uuid('floorId harus UUID valid'),
  unitCode: z
    .string()
    .trim()
    .min(2, 'Kode unit minimal 2 karakter')
    .max(16)
    .regex(/^[A-Z0-9-]+$/, 'Kode unit hanya boleh huruf kapital, angka, dan tanda hubung'),
  bedroomCount: z.number().int().min(0).max(10).default(2),
  areaSqm: z.number().positive().max(2000).default(68.5),
  occupancyMode: z.enum(OCCUPANCY_MODES).default('VACANT'),
});

export const updateUnitSchema = z.object({
  status: z.enum(UNIT_STATUSES).optional(),
  occupancyMode: z.enum(OCCUPANCY_MODES).optional(),
  bedroomCount: z.number().int().min(0).max(10).optional(),
  areaSqm: z.number().positive().max(2000).optional(),
});

export const createLeaseSchema = z
  .object({
    unitId: z.string().uuid('unitId harus UUID valid'),
    tenantUserId: z.string().uuid('tenantUserId harus UUID valid'),
    startsAtUtc: z.string().datetime(),
    endsAtUtc: z.string().datetime(),
    notes: z.string().trim().max(500).optional(),
  })
  .refine((d) => new Date(d.endsAtUtc).getTime() > new Date(d.startsAtUtc).getTime(), {
    message: 'Tanggal berakhir lease harus lebih lambat dari tanggal mulai.',
    path: ['endsAtUtc'],
  });

export const terminateLeaseSchema = z.object({
  reason: z.string().trim().min(5, 'Alasan terminasi minimal 5 karakter').max(500),
});

export const FAMILY_GRANT_SCOPES = [
  'ACCESS_DOOR',
  'ROOM_CONTROL',
  'PACKAGES',
  'FACILITIES',
  'MAINTENANCE',
] as const;

export const inviteFamilyMemberSchema = z
  .object({
    email: z.string().trim().email('Format email tidak valid').max(255),
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: z.string().trim().min(8).max(24).optional(),
    scopes: z.array(z.enum(FAMILY_GRANT_SCOPES)).min(1, 'Pilih minimal 1 scope izin'),
    startsAtUtc: z.string().datetime().optional(),
    endsAtUtc: z.string().datetime().optional(),
  })
  .refine(
    (d) =>
      !d.startsAtUtc ||
      !d.endsAtUtc ||
      new Date(d.endsAtUtc).getTime() > new Date(d.startsAtUtc).getTime(),
    {
      message: 'Waktu berakhir akses keluarga harus setelah waktu mulai.',
      path: ['endsAtUtc'],
    },
  );

export type LoginInput = z.infer<typeof loginSchema>;
export type IssueQrInput = z.infer<typeof issueQrSchema>;
export type ValidateQrInput = z.infer<typeof validateQrSchema>;
export type DeviceCommandInput = z.infer<typeof deviceCommandSchema>;
export type EmergencyAccessInput = z.infer<typeof emergencyAccessSchema>;
export type CreateCameraInput = z.infer<typeof createCameraSchema>;
export type CreateMaintenanceTicketInput = z.infer<typeof createMaintenanceTicketSchema>;
export type CreateVisitorInvitationInput = z.infer<typeof createVisitorInvitationSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type CreateUnitInput = z.infer<typeof createUnitSchema>;
export type UpdateUnitInput = z.infer<typeof updateUnitSchema>;
export type CreateLeaseInput = z.infer<typeof createLeaseSchema>;
export type TerminateLeaseInput = z.infer<typeof terminateLeaseSchema>;
export const createCredentialSchema = z
  .object({
    userId: z.string().uuid(),
    unitId: z.string().uuid().nullable().optional(),
    accessPointId: z.string().uuid().nullable().optional(),
    method: z.enum(['DYNAMIC_QR', 'NFC_CARD', 'NFC_HCE']),
    startsAtUtc: z.string().datetime().optional(),
    endsAtUtc: z.string().datetime().nullable().optional(),
  })
  .refine(
    (d) =>
      !d.startsAtUtc ||
      !d.endsAtUtc ||
      new Date(d.endsAtUtc).getTime() > new Date(d.startsAtUtc).getTime(),
    {
      message: 'Waktu berakhir kredensial harus setelah waktu mulai.',
      path: ['endsAtUtc'],
    },
  );

export const provisionNfcSchema = z.object({
  userId: z.string().uuid(),
  unitId: z.string().uuid(),
  accessPointId: z.string().uuid().optional(),
  method: z.enum(['NFC_CARD', 'NFC_HCE']).default('NFC_CARD'),
  endsAtUtc: z.string().datetime().nullable().optional(),
});

export type InviteFamilyMemberInput = z.infer<typeof inviteFamilyMemberSchema>;
export const updateSceneSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  actions: z
    .array(
      z.object({
        deviceId: z.string().uuid(),
        command: z.string().trim().min(2).max(64),
        payload: z.record(z.unknown()).default({}),
        sequence: z.number().int().min(1).max(100),
      }),
    )
    .optional(),
});

export const updateDeviceStatusSchema = z.object({
  lifecycleStatus: z.enum(['ONLINE', 'OFFLINE', 'DEGRADED', 'ERROR', 'MAINTENANCE']),
});

// =============================================================================
// FASE 5 — BUILDING SERVICES SCHEMAS
// =============================================================================

export const assignMaintenanceTicketSchema = z.object({
  technicianUserId: z.string().uuid('technicianUserId harus UUID valid'),
  scheduledAtUtc: z.string().datetime().optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const updateMaintenanceTicketSchema = z.object({
  status: z
    .enum([
      'UNDER_REVIEW',
      'ASSIGNED',
      'IN_PROGRESS',
      'WAITING_PART',
      'RESOLVED',
      'CLOSED',
      'REJECTED',
      'CANCELLED',
    ])
    .optional(),
  note: z.string().trim().min(3, 'Catatan minimal 3 karakter').max(2000),
  resolutionSummary: z.string().trim().max(2000).optional(),
  failureCategory: z.string().trim().max(80).optional(),
});

export const uploadAttachmentSchema = z.object({
  fileName: z.string().trim().min(1).max(180),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'application/pdf']),
  contentBase64: z.string().min(8).max(16_000_000),
  stage: z.enum(['INITIAL', 'BEFORE_WORK', 'AFTER_WORK', 'GENERAL']).default('GENERAL'),
});

export const createPackageSchema = z.object({
  unitId: z.string().uuid('unitId harus UUID valid'),
  recipientUserId: z.string().uuid().optional(),
  recipientName: z.string().trim().min(2).max(120),
  courier: z.string().trim().min(2).max(80),
  trackingNumber: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(500).optional(),
  photoBase64: z.string().max(10_000_000).optional(),
  photoMimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional(),
});

export const verifyPackagePickupSchema = z.object({
  token: z.string().min(12, 'Token pickup tidak valid').max(256),
});

export const validateVisitorSchema = z.object({
  token: z.string().min(12, 'Token QR visitor tidak valid').max(256),
  accessPointId: z.string().uuid('accessPointId harus UUID valid'),
});

export const facilityImageUploadSchema = z.object({
  fileName: z.string().trim().min(1).max(160),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  contentBase64: z.string().min(20),
});

export const createFacilitySchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(32)
    .regex(/^[A-Z0-9-]+$/, 'Kode fasilitas huruf kapital, angka, dan tanda hubung'),
  name: z.string().trim().min(2).max(120),
  areaId: z.string().uuid().optional(),
  description: z.string().trim().max(500).optional(),
  capacity: z.number().int().min(1).max(500),
  openTime: z.string().regex(/^\d{2}:\d{2}$/, 'Format HH:MM').default('07:00'),
  closeTime: z.string().regex(/^\d{2}:\d{2}$/, 'Format HH:MM').default('22:00'),
  minDurationMinutes: z.number().int().min(15).max(480).default(60),
  maxDurationMinutes: z.number().int().min(30).max(720).default(240),
  hourlyRateIdr: z.number().int().min(0).max(50_000_000).default(0),
  requiresApproval: z.boolean().default(false),
  cancellationPolicy: z.string().trim().min(5).max(500).default('Pembatalan gratis hingga 2 jam sebelum jadwal.'),
  image: facilityImageUploadSchema.optional(),
});

export const updateFacilitySchema = createFacilitySchema.partial().extend({
  isActive: z.boolean().optional(),
  removeImage: z.boolean().optional(),
});

export const createFacilityBookingSchema = z
  .object({
    facilityId: z.string().uuid(),
    unitId: z.string().uuid(),
    startsAtUtc: z.string().datetime(),
    endsAtUtc: z.string().datetime(),
    guestCount: z.number().int().min(1).max(200).default(2),
  })
  .refine((d) => new Date(d.endsAtUtc).getTime() > new Date(d.startsAtUtc).getTime(), {
    message: 'Waktu selesai booking harus lebih lambat dari waktu mulai.',
    path: ['endsAtUtc'],
  });

export const reviewFacilityBookingSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  reviewNote: z.string().trim().max(500).optional(),
});

export const cancelFacilityBookingSchema = z.object({
  reason: z.string().trim().min(3).max(500).default('Dibatalkan oleh penghuni'),
});

export const createAnnouncementSchema = z.object({
  title: z.string().trim().min(3).max(160),
  body: z.string().trim().min(10).max(4000),
  priority: z.enum(['NORMAL', 'IMPORTANT', 'EMERGENCY']).default('NORMAL'),
  targetScope: z.enum(['ALL', 'RESIDENTS', 'STAFF', 'UNIT']).default('ALL'),
  targetUnitIds: z.array(z.string().uuid()).default([]),
});

export const createIncidentSchema = z.object({
  unitId: z.string().uuid().optional(),
  areaId: z.string().uuid().optional(),
  category: z.string().trim().min(2).max(64),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('HIGH'),
  locationLabel: z.string().trim().min(2).max(160),
  description: z.string().trim().min(10).max(2000),
});

export const updateIncidentSchema = z.object({
  status: z.enum(['ACKNOWLEDGED', 'DISPATCHED', 'RESOLVED', 'CLOSED']),
  resolutionNote: z.string().trim().max(2000).optional(),
});

// =============================================================================
// FASE 6 — CCTV PRIVACY ENGINE & BILLING IDEMPOTENCY SCHEMAS
// =============================================================================

export const createFootageRequestSchema = z
  .object({
    cameraId: z.string().uuid('cameraId harus UUID valid'),
    rangeStartsAtUtc: z.string().datetime(),
    rangeEndsAtUtc: z.string().datetime(),
    incidentReference: z.string().trim().max(120).optional(),
    reason: z.string().trim().min(10, 'Alasan permintaan rekaman minimal 10 karakter').max(1000),
  })
  .refine((d) => new Date(d.rangeEndsAtUtc).getTime() > new Date(d.rangeStartsAtUtc).getTime(), {
    message: 'Waktu selesai rekaman harus setelah waktu mulai.',
    path: ['rangeEndsAtUtc'],
  });

export const reviewFootageRequestSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  reviewNote: z.string().trim().min(3).max(1000),
});

export const createInvoiceSchema = z.object({
  unitId: z.string().uuid('unitId harus UUID valid'),
  billedUserId: z.string().uuid('billedUserId harus UUID valid'),
  billingPeriod: z.string().regex(/^\d{4}-\d{2}$/, 'Format periode YYYY-MM'),
  dueDateUtc: z.string().datetime(),
  notes: z.string().trim().max(500).optional(),
  items: z
    .array(
      z.object({
        itemType: z.enum(['IPL', 'UTILITY', 'FACILITY', 'PENALTY', 'OTHER']),
        description: z.string().trim().min(2).max(200),
        quantity: z.number().int().min(1).max(1000).default(1),
        unitPriceIdr: z.number().int().min(0).max(500_000_000),
      }),
    )
    .min(1, 'Minimal 1 item tagihan'),
});

export const recordManualPaymentSchema = z.object({
  invoiceId: z.string().uuid(),
  method: z.enum(['MANUAL_BANK_TRANSFER', 'MANUAL_CASH']).default('MANUAL_BANK_TRANSFER'),
  amountIdr: z.number().int().min(1).max(500_000_000),
  providerReference: z.string().trim().min(4).max(120),
  notes: z.string().trim().max(500).optional(),
});

export const initiateSandboxCheckoutSchema = z.object({
  method: z.enum(['VIRTUAL_ACCOUNT_SANDBOX', 'QRIS_SANDBOX']).default('VIRTUAL_ACCOUNT_SANDBOX'),
  amountIdr: z.number().int().min(1).max(500_000_000).optional(),
});

export const paymentWebhookPayloadSchema = z.object({
  eventId: z.string().trim().min(6).max(128),
  providerReference: z.string().trim().min(4).max(128),
  invoiceNumber: z.string().trim().min(4).max(64).optional(),
  amountIdr: z.number().int().min(1).max(500_000_000),
  status: z.enum(['CONFIRMED', 'FAILED', 'REFUNDED']),
  paidAtUtc: z.string().datetime().optional(),
});

export type CreateCredentialInput = z.infer<typeof createCredentialSchema>;
export type ProvisionNfcInput = z.infer<typeof provisionNfcSchema>;
export type UpdateSceneInput = z.infer<typeof updateSceneSchema>;
export type UpdateDeviceStatusInput = z.infer<typeof updateDeviceStatusSchema>;
export type AssignMaintenanceTicketInput = z.infer<typeof assignMaintenanceTicketSchema>;
export type UpdateMaintenanceTicketInput = z.infer<typeof updateMaintenanceTicketSchema>;
export type UploadAttachmentInput = z.infer<typeof uploadAttachmentSchema>;
export type CreatePackageInput = z.infer<typeof createPackageSchema>;
export type VerifyPackagePickupInput = z.infer<typeof verifyPackagePickupSchema>;
export type ValidateVisitorInput = z.infer<typeof validateVisitorSchema>;
export type CreateFacilityInput = z.infer<typeof createFacilitySchema>;
export type UpdateFacilityInput = z.infer<typeof updateFacilitySchema>;
export type CreateFacilityBookingInput = z.infer<typeof createFacilityBookingSchema>;
export type ReviewFacilityBookingInput = z.infer<typeof reviewFacilityBookingSchema>;
export type CancelFacilityBookingInput = z.infer<typeof cancelFacilityBookingSchema>;
export type CreateAnnouncementInput = z.infer<typeof createAnnouncementSchema>;
export type CreateIncidentInput = z.infer<typeof createIncidentSchema>;
export type UpdateIncidentInput = z.infer<typeof updateIncidentSchema>;
export type CreateFootageRequestInput = z.infer<typeof createFootageRequestSchema>;
export type ReviewFootageRequestInput = z.infer<typeof reviewFootageRequestSchema>;
export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;
export type RecordManualPaymentInput = z.infer<typeof recordManualPaymentSchema>;
export type InitiateSandboxCheckoutInput = z.infer<typeof initiateSandboxCheckoutSchema>;
export type PaymentWebhookPayloadInput = z.infer<typeof paymentWebhookPayloadSchema>;
