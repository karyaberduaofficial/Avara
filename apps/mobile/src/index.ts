import type { RoleCode } from '@avara/shared-types';
import { colors, layout } from '@avara/ui-tokens';

/**
 * Phase 0 Workspace Bootstrap — replaced by full Expo React Native app in Phase 1.
 */
export const mobileBootstrapInfo = {
  appName: 'AVARA Living',
  primaryBrandColor: colors.brand.navy900,
  minTouchTargetPx: layout.touchTargetMinPx,
  primaryTabs: ['Home', 'Access', 'Devices', 'Services', 'Profile'] as const,
  supportedResidentRoles: [
    'UNIT_OWNER',
    'TENANT',
    'FAMILY_MEMBER',
  ] satisfies RoleCode[],
} as const;
