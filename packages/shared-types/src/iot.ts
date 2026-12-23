import type {
  AccessDecision,
  DeviceCommandStatus,
  DeviceLifecycleStatus,
  DoorCommandProgress,
  IntegrationMode,
} from './enums.js';

const SAFE_SEGMENT_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

function assertSafeTopicSegment(name: string, value: string): string {
  if (!SAFE_SEGMENT_REGEX.test(value)) {
    throw new Error(
      `Invalid MQTT topic segment "${name}": only alphanumeric, hyphen, and underscore (1-64 chars) are permitted. Never place PII or MQTT wildcards in topic segments.`,
    );
  }
  return value;
}

export const mqttTopics = {
  deviceCommand(buildingId: string, deviceId: string): string {
    const b = assertSafeTopicSegment('buildingId', buildingId);
    const d = assertSafeTopicSegment('deviceId', deviceId);
    return `avara/${b}/devices/${d}/command`;
  },
  deviceState(buildingId: string, deviceId: string): string {
    const b = assertSafeTopicSegment('buildingId', buildingId);
    const d = assertSafeTopicSegment('deviceId', deviceId);
    return `avara/${b}/devices/${d}/state`;
  },
  deviceEvent(buildingId: string, deviceId: string): string {
    const b = assertSafeTopicSegment('buildingId', buildingId);
    const d = assertSafeTopicSegment('deviceId', deviceId);
    return `avara/${b}/devices/${d}/event`;
  },
  accessEvent(buildingId: string, accessPointId: string): string {
    const b = assertSafeTopicSegment('buildingId', buildingId);
    const a = assertSafeTopicSegment('accessPointId', accessPointId);
    return `avara/${b}/access/${a}/event`;
  },
  gatewayHealth(buildingId: string, gatewayId: string): string {
    const b = assertSafeTopicSegment('buildingId', buildingId);
    const g = assertSafeTopicSegment('gatewayId', gatewayId);
    return `avara/${b}/gateway/${g}/health`;
  },
} as const;

export interface DeviceCommandMessage {
  commandId: string;
  deviceId: string;
  command: string;
  payload: Record<string, unknown>;
  issuedAtUtc: string;
  idempotencyKey: string;
}

export interface DeviceStateMessage {
  deviceId: string;
  integrationMode: IntegrationMode;
  lifecycleStatus: DeviceLifecycleStatus;
  state: Record<string, unknown>;
  reportedAtUtc: string;
}

export interface DeviceCommandAckMessage {
  commandId: string;
  deviceId: string;
  status: DeviceCommandStatus;
  reasonCode?: string;
  occurredAtUtc: string;
}

export interface AccessControllerEventMessage {
  eventId: string;
  accessPointId: string;
  decision: AccessDecision;
  progress: DoorCommandProgress;
  hasDoorSensor: boolean;
  reasonCode?: string;
  occurredAtUtc: string;
}

/**
 * Hardware-agnostic adapter contracts.
 * Physical vendor integrations and the simulator implement these identical interfaces.
 */
export interface SmartLockAdapter {
  readonly integrationMode: IntegrationMode;
  sendUnlockCommand(params: {
    deviceId: string;
    accessPointId: string;
    commandId: string;
    durationSeconds?: number;
  }): Promise<{
    progress: DoorCommandProgress;
    hasDoorSensor: boolean;
    acknowledgedAtUtc: string;
  }>;
}

export interface SmartLampAdapter {
  readonly integrationMode: IntegrationMode;
  executeCommand(message: DeviceCommandMessage): Promise<DeviceCommandAckMessage>;
}

export interface NfcCredentialAdapter {
  readonly integrationMode: IntegrationMode;
  readonly supportsIosHce: boolean;
  readonly supportsAndroidHce: boolean;
  readonly supportsDesfireCard: boolean;
  provisionCredential(params: {
    userId: string;
    unitId: string;
    accessPointIds: string[];
    credentialMethod: 'NFC_CARD' | 'NFC_HCE';
  }): Promise<{ credentialRef: string; provisionedAtUtc: string }>;
  revokeCredential(credentialRef: string): Promise<{ revokedAtUtc: string }>;
}

export interface CameraStreamAdapter {
  readonly integrationMode: IntegrationMode;
  createSignedStreamSession(params: {
    cameraId: string;
    streamSourceRef: string;
    ttlSeconds: number;
  }): Promise<{
    signedUrl: string;
    expiresAtUtc: string;
    isDemoFootage: boolean;
    protocol: 'HLS' | 'WEBRTC' | 'MP4_SIGNED';
  }>;
}
