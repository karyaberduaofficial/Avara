import { PERMISSION_KEYS, ROLE_CODES } from '@avara/shared-types';

/**
 * Phase 0 Workspace Bootstrap — replaced by full NestJS (Fastify) + Prisma app in Phase 1.
 */
export const apiBootstrapInfo = {
  service: 'avara-core-api',
  apiPrefix: '/api/v1',
  propertyTimezone: 'Asia/Jakarta',
  registeredRolesCount: ROLE_CODES.length,
  registeredPermissionsCount: PERMISSION_KEYS.length,
} as const;
