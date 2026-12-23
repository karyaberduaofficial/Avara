import { mqttTopics, type IntegrationMode } from '@avara/shared-types';

/**
 * Phase 0 Workspace Bootstrap — full MQTT Smart Lock, QR Scanner & Room Device Simulator built in Phases 3 & 4.
 */
export const simulatorBootstrapInfo = {
  service: 'avara-iot-simulator',
  defaultIntegrationMode: 'SIMULATED' satisfies IntegrationMode,
  sampleHealthTopic: mqttTopics.gatewayHealth('avara-residence', 'sim-gw-01'),
} as const;
