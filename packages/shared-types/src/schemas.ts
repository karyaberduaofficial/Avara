import { z } from 'zod';
import {
  PRIVACY_ZONES,
  TICKET_PRIORITIES,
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

export type LoginInput = z.infer<typeof loginSchema>;
export type IssueQrInput = z.infer<typeof issueQrSchema>;
export type ValidateQrInput = z.infer<typeof validateQrSchema>;
export type DeviceCommandInput = z.infer<typeof deviceCommandSchema>;
export type EmergencyAccessInput = z.infer<typeof emergencyAccessSchema>;
export type CreateCameraInput = z.infer<typeof createCameraSchema>;
export type CreateMaintenanceTicketInput = z.infer<typeof createMaintenanceTicketSchema>;
export type CreateVisitorInvitationInput = z.infer<typeof createVisitorInvitationSchema>;
