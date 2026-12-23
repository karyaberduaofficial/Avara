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

export type CreateCredentialInput = z.infer<typeof createCredentialSchema>;
export type ProvisionNfcInput = z.infer<typeof provisionNfcSchema>;
export type UpdateSceneInput = z.infer<typeof updateSceneSchema>;
export type UpdateDeviceStatusInput = z.infer<typeof updateDeviceStatusSchema>;
