export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'ACCESS_DENIED',
  'ACCOUNT_INACTIVE',
  'RATE_LIMITED',
  'NOT_FOUND',
  'CONFLICT',
  'IDEMPOTENCY_CONFLICT',
  'TOKEN_EXPIRED',
  'TOKEN_REVOKED',
  'TOKEN_ALREADY_USED',
  'TOKEN_INVALID',
  'OUTSIDE_SCHEDULE',
  'AREA_NOT_PERMITTED',
  'BOOKING_CONFLICT',
  'PAYLOAD_TOO_LARGE',
  'STORAGE_NOT_CONFIGURED',
  'STORAGE_UPLOAD_FAILED',
  'OCCUPANCY_RESTRICTED',
  'PRIVACY_ZONE_PROHIBITED',
  'SAFETY_DEVICE_PROTECTED',
  'DEVICE_OFFLINE',
  'DEVICE_COMMAND_TIMEOUT',
  'CAPACITY_EXCEEDED',
  'WEBHOOK_SIGNATURE_INVALID',
  'INTERNAL_ERROR',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export interface PaginationMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

export interface ResponseMeta {
  requestId: string;
  timestamp: string;
  pagination?: PaginationMeta;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta: ResponseMeta;
}

export interface ApiErrorDetail {
  field?: string;
  message: string;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: ErrorCode;
    message: string;
    details?: ApiErrorDetail[];
  };
  meta: ResponseMeta;
}

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;
