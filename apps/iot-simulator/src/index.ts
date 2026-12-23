import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mqtt from 'mqtt';
import {
  mqttTopics,
  type AccessControllerEventMessage,
  type DeviceCommandAckMessage,
  type DeviceCommandMessage,
  type DeviceStateMessage,
  type IntegrationMode,
} from '@avara/shared-types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

export const SIMULATOR_INTEGRATION_MODE: IntegrationMode = 'SIMULATED';

export interface SimulatorDeviceProfile {
  deviceId: string;
  deviceCode: string;
  hasDoorSensor: boolean;
  online: boolean;
  state: Record<string, unknown>;
}

/**
 * Pure protocol simulator helper (tested cleanly without external broker dependency).
 */
export function buildSimulatedCommandAck(
  device: SimulatorDeviceProfile,
  cmd: DeviceCommandMessage,
): DeviceCommandAckMessage {
  const now = new Date().toISOString();
  if (!device.online) {
    return {
      commandId: cmd.commandId,
      deviceId: cmd.deviceId,
      status: 'FAILED',
      reasonCode: 'DEVICE_OFFLINE',
      occurredAtUtc: now,
    };
  }
  return {
    commandId: cmd.commandId,
    deviceId: cmd.deviceId,
    status: 'SUCCEEDED',
    occurredAtUtc: now,
  };
}

export function buildSimulatedAccessEvent(params: {
  eventId: string;
  accessPointId: string;
  granted: boolean;
  hasDoorSensor: boolean;
  reasonCode: string;
}): AccessControllerEventMessage {
  return {
    eventId: params.eventId,
    accessPointId: params.accessPointId,
    decision: params.granted ? 'GRANTED' : 'DENIED',
    progress: !params.granted
      ? 'FAILED'
      : params.hasDoorSensor
        ? 'DOOR_OPEN_CONFIRMED'
        : 'DEVICE_ACKNOWLEDGED',
    hasDoorSensor: params.hasDoorSensor,
    reasonCode: params.reasonCode,
    occurredAtUtc: new Date().toISOString(),
  };
}

export function startMqttSimulator(): void {
  const brokerUrl = process.env.MQTT_BROKER_URL;
  const username = process.env.MQTT_SIM_USER;
  const password = process.env.MQTT_SIM_PASSWORD;
  const buildingId = 'AVARA-RES-01';
  const gatewayId = 'sim-gw-01';

  if (!brokerUrl || !username || !password) {
    throw new Error('MQTT_BROKER_URL, MQTT_SIM_USER, and MQTT_SIM_PASSWORD are required in environment.');
  }

  const devices = new Map<string, SimulatorDeviceProfile>([
    ['LOCK-LOBBY-01', { deviceId: 'LOCK-LOBBY-01', deviceCode: 'LOCK-LOBBY-01', hasDoorSensor: true, online: true, state: { locked: true } }],
    ['LOCK-12A-01', { deviceId: 'LOCK-12A-01', deviceCode: 'LOCK-12A-01', hasDoorSensor: false, online: true, state: { locked: true } }],
    ['LOCK-12B-01', { deviceId: 'LOCK-12B-01', deviceCode: 'LOCK-12B-01', hasDoorSensor: true, online: true, state: { locked: true } }],
  ]);

  const client = mqtt.connect(brokerUrl, {
    username,
    password,
    clientId: `avara_sim_${Date.now()}`,
    reconnectPeriod: 3000,
  });

  client.on('connect', () => {
    console.log(`[AVARA IoT Simulator] Connected to MQTT broker (Mode: ${SIMULATOR_INTEGRATION_MODE})`);
    client.subscribe(`avara/${buildingId}/devices/+/command`, { qos: 1 });

    const publishHealth = () => {
      client.publish(
        mqttTopics.gatewayHealth(buildingId, gatewayId),
        JSON.stringify({
          gatewayId,
          integrationMode: SIMULATOR_INTEGRATION_MODE,
          status: 'ONLINE',
          simulatedDevicesCount: devices.size,
          reportedAtUtc: new Date().toISOString(),
        }),
        { qos: 1 },
      );
    };

    publishHealth();
    setInterval(publishHealth, 30_000);
  });

  client.on('message', (topic, rawPayload) => {
    try {
      const cmd = JSON.parse(rawPayload.toString('utf8')) as DeviceCommandMessage;
      const profile = devices.get(cmd.deviceId) ?? {
        deviceId: cmd.deviceId,
        deviceCode: cmd.deviceId,
        hasDoorSensor: false,
        online: true,
        state: {},
      };

      const ack = buildSimulatedCommandAck(profile, cmd);
      client.publish(mqttTopics.deviceEvent(buildingId, cmd.deviceId), JSON.stringify(ack), { qos: 1 });

      if (ack.status === 'SUCCEEDED') {
        profile.state = { ...profile.state, lastCommand: cmd.command, ...cmd.payload };
        const nextState: DeviceStateMessage = {
          deviceId: cmd.deviceId,
          integrationMode: SIMULATOR_INTEGRATION_MODE,
          lifecycleStatus: 'ONLINE',
          state: profile.state,
          reportedAtUtc: new Date().toISOString(),
        };
        client.publish(mqttTopics.deviceState(buildingId, cmd.deviceId), JSON.stringify(nextState), { qos: 1 });
      }
      console.log(`[AVARA IoT Simulator] Handled ${topic} -> ${ack.status}`);
    } catch (err) {
      console.error('[AVARA IoT Simulator] Failed to process message:', err);
    }
  });

  client.on('error', (err) => {
    console.error('[AVARA IoT Simulator] MQTT error:', err.message);
  });
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  startMqttSimulator();
}
