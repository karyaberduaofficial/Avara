export const ROLE_CODES = [
  'SUPER_ADMIN',
  'BUILDING_MANAGER',
  'RECEPTIONIST',
  'SECURITY',
  'TECHNICIAN',
  'UNIT_OWNER',
  'TENANT',
  'FAMILY_MEMBER',
  'GUEST',
] as const;
export type RoleCode = (typeof ROLE_CODES)[number];

export const ACCOUNT_STATUSES = ['ACTIVE', 'INACTIVE', 'SUSPENDED', 'LOCKED'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const INTEGRATION_MODES = [
  'PHYSICAL_INTEGRATION',
  'SIMULATED',
  'DEMO_MEDIA',
  'PLANNED',
  'OFFLINE',
  'ERROR',
] as const;
export type IntegrationMode = (typeof INTEGRATION_MODES)[number];

export const OCCUPANCY_MODES = [
  'VACANT',
  'OWNER_OCCUPIED',
  'TENANT_OCCUPIED',
  'UNDER_HANDOVER',
] as const;
export type OccupancyMode = (typeof OCCUPANCY_MODES)[number];

export const UNIT_STATUSES = ['ACTIVE', 'MAINTENANCE', 'INACTIVE'] as const;
export type UnitStatus = (typeof UNIT_STATUSES)[number];

export const UNIT_RELATIONSHIP_TYPES = ['UNIT_OWNER', 'TENANT', 'FAMILY_MEMBER'] as const;
export type UnitRelationshipType = (typeof UNIT_RELATIONSHIP_TYPES)[number];

export const LEASE_STATUSES = ['DRAFT', 'ACTIVE', 'EXPIRED', 'TERMINATED'] as const;
export type LeaseStatus = (typeof LEASE_STATUSES)[number];

export const ACCESS_METHODS = [
  'DYNAMIC_QR',
  'NFC_CARD',
  'NFC_HCE',
  'EMERGENCY_OVERRIDE',
] as const;
export type AccessMethod = (typeof ACCESS_METHODS)[number];

export const CREDENTIAL_STATUSES = [
  'PENDING',
  'ACTIVE',
  'SUSPENDED',
  'REVOKED',
  'EXPIRED',
  'REJECTED',
] as const;
export type CredentialStatus = (typeof CREDENTIAL_STATUSES)[number];

export const ACCESS_DECISIONS = ['GRANTED', 'DENIED'] as const;
export type AccessDecision = (typeof ACCESS_DECISIONS)[number];

/**
 * Strictly distinguishes backend decision vs command transmission vs physical door state.
 * UI MUST NEVER present UNLOCK_COMMAND_SENT or DEVICE_ACKNOWLEDGED as DOOR_OPEN_CONFIRMED.
 */
export const DOOR_COMMAND_PROGRESSES = [
  'ACCESS_GRANTED',
  'UNLOCK_COMMAND_SENT',
  'DEVICE_ACKNOWLEDGED',
  'DOOR_OPEN_CONFIRMED',
  'FAILED',
  'TIMEOUT',
] as const;
export type DoorCommandProgress = (typeof DOOR_COMMAND_PROGRESSES)[number];

export const DEVICE_CATEGORIES = [
  'ACCESS',
  'LIGHTING',
  'CLIMATE',
  'CURTAIN',
  'SAFETY_SENSOR',
  'CCTV',
  'FACILITY',
] as const;
export type DeviceCategory = (typeof DEVICE_CATEGORIES)[number];

export const DEVICE_LIFECYCLE_STATUSES = [
  'PROVISIONING',
  'ONLINE',
  'OFFLINE',
  'DEGRADED',
  'ERROR',
  'MAINTENANCE',
  'RETIRED',
  'UNKNOWN',
] as const;
export type DeviceLifecycleStatus = (typeof DEVICE_LIFECYCLE_STATUSES)[number];

export const DEVICE_COMMAND_STATUSES = [
  'QUEUED',
  'SENT',
  'ACKNOWLEDGED',
  'SUCCEEDED',
  'FAILED',
  'TIMEOUT',
  'CANCELLED',
] as const;
export type DeviceCommandStatus = (typeof DEVICE_COMMAND_STATUSES)[number];

export const SCENE_KEYS = ['LEAVING', 'SLEEPING', 'WELCOME_HOME'] as const;
export type SceneKey = (typeof SCENE_KEYS)[number];

export const PRIVACY_ZONES = [
  'PRIVATE_UNIT',
  'COMMON_RESTRICTED',
  'COMMON_APPROVED_VIEW',
  'PROHIBITED_PRIVATE',
] as const;
export type PrivacyZone = (typeof PRIVACY_ZONES)[number];

export const MAINTENANCE_TICKET_STATUSES = [
  'SUBMITTED',
  'UNDER_REVIEW',
  'ASSIGNED',
  'IN_PROGRESS',
  'WAITING_PART',
  'RESOLVED',
  'CLOSED',
  'REJECTED',
  'CANCELLED',
] as const;
export type MaintenanceTicketStatus = (typeof MAINTENANCE_TICKET_STATUSES)[number];

export const TICKET_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

export const PACKAGE_STATUSES = [
  'RECEIVED',
  'NOTIFIED',
  'READY_FOR_PICKUP',
  'PICKED_UP',
  'RETURNED',
  'CANCELLED',
] as const;
export type PackageStatus = (typeof PACKAGE_STATUSES)[number];

export const VISITOR_TYPES = [
  'GUEST',
  'FAMILY_VISITOR',
  'HOUSEKEEPING',
  'MAINTENANCE',
  'DELIVERY',
] as const;
export type VisitorType = (typeof VISITOR_TYPES)[number];

export const VISITOR_INVITATION_STATUSES = [
  'ACTIVE',
  'USED',
  'EXPIRED',
  'CANCELLED',
  'REJECTED',
] as const;
export type VisitorInvitationStatus = (typeof VISITOR_INVITATION_STATUSES)[number];

export const BOOKING_STATUSES = [
  'PENDING',
  'CONFIRMED',
  'REJECTED',
  'CANCELLED',
  'COMPLETED',
  'NO_SHOW',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const INVOICE_STATUSES = [
  'DRAFT',
  'ISSUED',
  'PARTIALLY_PAID',
  'PAID',
  'OVERDUE',
  'VOID',
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const PAYMENT_STATUSES = ['PENDING', 'CONFIRMED', 'FAILED', 'REFUNDED'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const INCIDENT_STATUSES = [
  'REPORTED',
  'ACKNOWLEDGED',
  'DISPATCHED',
  'RESOLVED',
  'CLOSED',
] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export const FOOTAGE_REQUEST_STATUSES = [
  'SUBMITTED',
  'UNDER_REVIEW',
  'APPROVED',
  'REJECTED',
  'FULFILLED',
  'CLOSED',
] as const;
export type FootageRequestStatus = (typeof FOOTAGE_REQUEST_STATUSES)[number];
