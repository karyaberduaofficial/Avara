import type {
  DeviceLifecycleStatus,
  DoorCommandProgress,
  IntegrationMode,
} from '@avara/shared-types';
import { colors } from './colors.js';

export interface StatusBadgeToken {
  label: string;
  backgroundColor: string;
  borderColor: string;
  textColor: string;
}

/**
 * Honest representation badges (Master PRD Section 3.3 & 14.6).
 * Always render text label + semantic color (never color alone).
 */
export const INTEGRATION_MODE_BADGES: Record<IntegrationMode, StatusBadgeToken> = {
  PHYSICAL_INTEGRATION: {
    label: 'PHYSICAL',
    backgroundColor: colors.semantic.successBg,
    borderColor: colors.semantic.successBorder,
    textColor: colors.semantic.successText,
  },
  SIMULATED: {
    label: 'SIMULATED',
    backgroundColor: colors.semantic.infoBg,
    borderColor: colors.semantic.infoBorder,
    textColor: colors.semantic.infoText,
  },
  DEMO_MEDIA: {
    label: 'DEMO FOOTAGE',
    backgroundColor: colors.semantic.warningBg,
    borderColor: colors.semantic.warningBorder,
    textColor: colors.semantic.warningText,
  },
  PLANNED: {
    label: 'PLANNED',
    backgroundColor: colors.semantic.neutralBg,
    borderColor: colors.semantic.neutralBorder,
    textColor: colors.semantic.neutralText,
  },
  OFFLINE: {
    label: 'OFFLINE',
    backgroundColor: colors.semantic.neutralBg,
    borderColor: colors.semantic.neutralBorder,
    textColor: colors.semantic.neutralText,
  },
  ERROR: {
    label: 'ERROR',
    backgroundColor: colors.semantic.dangerBg,
    borderColor: colors.semantic.dangerBorder,
    textColor: colors.semantic.dangerText,
  },
};

export const DEVICE_LIFECYCLE_BADGES: Record<DeviceLifecycleStatus, StatusBadgeToken> = {
  PROVISIONING: {
    label: 'Provisioning',
    backgroundColor: colors.semantic.infoBg,
    borderColor: colors.semantic.infoBorder,
    textColor: colors.semantic.infoText,
  },
  ONLINE: {
    label: 'Online',
    backgroundColor: colors.semantic.successBg,
    borderColor: colors.semantic.successBorder,
    textColor: colors.semantic.successText,
  },
  OFFLINE: {
    label: 'Offline',
    backgroundColor: colors.semantic.neutralBg,
    borderColor: colors.semantic.neutralBorder,
    textColor: colors.semantic.neutralText,
  },
  DEGRADED: {
    label: 'Degraded',
    backgroundColor: colors.semantic.warningBg,
    borderColor: colors.semantic.warningBorder,
    textColor: colors.semantic.warningText,
  },
  ERROR: {
    label: 'Error',
    backgroundColor: colors.semantic.dangerBg,
    borderColor: colors.semantic.dangerBorder,
    textColor: colors.semantic.dangerText,
  },
  MAINTENANCE: {
    label: 'Maintenance',
    backgroundColor: colors.semantic.warningBg,
    borderColor: colors.semantic.warningBorder,
    textColor: colors.semantic.warningText,
  },
  RETIRED: {
    label: 'Retired',
    backgroundColor: colors.semantic.neutralBg,
    borderColor: colors.semantic.neutralBorder,
    textColor: colors.semantic.neutralText,
  },
  UNKNOWN: {
    label: 'Unknown',
    backgroundColor: colors.semantic.neutralBg,
    borderColor: colors.semantic.neutralBorder,
    textColor: colors.semantic.neutralText,
  },
};

export const DOOR_PROGRESS_LABELS: Record<DoorCommandProgress, StatusBadgeToken> = {
  ACCESS_GRANTED: {
    label: 'Akses Disetujui',
    backgroundColor: colors.semantic.infoBg,
    borderColor: colors.semantic.infoBorder,
    textColor: colors.semantic.infoText,
  },
  UNLOCK_COMMAND_SENT: {
    label: 'Perintah Terkirim',
    backgroundColor: colors.semantic.infoBg,
    borderColor: colors.semantic.infoBorder,
    textColor: colors.semantic.infoText,
  },
  DEVICE_ACKNOWLEDGED: {
    label: 'Diterima Perangkat',
    backgroundColor: colors.semantic.successBg,
    borderColor: colors.semantic.successBorder,
    textColor: colors.semantic.successText,
  },
  DOOR_OPEN_CONFIRMED: {
    label: 'Pintu Terkonfirmasi Terbuka',
    backgroundColor: colors.semantic.successBg,
    borderColor: colors.semantic.successBorder,
    textColor: colors.semantic.successText,
  },
  FAILED: {
    label: 'Gagal Diproses',
    backgroundColor: colors.semantic.dangerBg,
    borderColor: colors.semantic.dangerBorder,
    textColor: colors.semantic.dangerText,
  },
  TIMEOUT: {
    label: 'Waktu Habis (Timeout)',
    backgroundColor: colors.semantic.warningBg,
    borderColor: colors.semantic.warningBorder,
    textColor: colors.semantic.warningText,
  },
};
