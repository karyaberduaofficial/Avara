import type { RoleCode } from '@avara/shared-types';
import { colors, INTEGRATION_MODE_BADGES } from '@avara/ui-tokens';

/**
 * Phase 0 Workspace Bootstrap — replaced by full Next.js App Router dashboard in Phase 1.
 */
export const webBootstrapInfo = {
  appName: 'AVARA Management',
  visualMode: 'OPERATIONAL_PRECISION',
  primaryBrandColor: colors.brand.navy900,
  demoBadgeLabel: INTEGRATION_MODE_BADGES.DEMO_MEDIA.label,
  supportedStaffRoles: [
    'SUPER_ADMIN',
    'BUILDING_MANAGER',
    'RECEPTIONIST',
    'SECURITY',
    'TECHNICIAN',
  ] satisfies RoleCode[],
} as const;
