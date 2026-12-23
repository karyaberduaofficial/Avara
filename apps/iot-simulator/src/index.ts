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
  isSafetyCritical?: boolean;
  state: Record<string, unknown>;
}

/**
 * Pure protocol simulator helpers (unit-tested cleanly without broker dependency).
 */
export function applySimulatedCommand(
  device: SimulatorDeviceProfile,
  cmd: DeviceCommandMessage,
): { ack: DeviceCommandAckMessage; nextState?: Record<string, unknown> } {
  const now = new Date().toISOString();
  if (!device.online) {
    return {
      ack: {
        commandId: cmd.commandId,
        deviceId: cmd.deviceId,
        status: 'FAILED',
        reasonCode: 'DEVICE_OFFLINE',
        occurredAtUtc: now,
      },
    };
  }
  if (device.isSafetyCritical) {
    return {
      ack: {
        commandId: cmd.commandId,
        deviceId: cmd.deviceId,
        status: 'FAILED',
        reasonCode: 'SAFETY_DEVICE_PROTECTED',
        occurredAtUtc: now,
      },
    };
  }

  const nextState: Record<string, unknown> = { ...device.state };
  if (cmd.command === 'SET_POWER') {
    if (typeof cmd.payload.value === 'boolean') nextState.power = cmd.payload.value;
    if (typeof cmd.payload.brightness === 'number') nextState.brightness = cmd.payload.brightness;
    if (typeof cmd.payload.tempC === 'number') nextState.tempC = cmd.payload.tempC;
  } else if (cmd.command === 'SET_BRIGHTNESS') {
    const val = typeof cmd.payload.brightness === 'number' ? cmd.payload.brightness : cmd.payload.value;
    if (typeof val === 'number') nextState.brightness = val;
  } else if (cmd.command === 'SET_TEMPERATURE') {
    const val = typeof cmd.payload.tempC === 'number' ? cmd.payload.tempC : cmd.payload.value;
    if (typeof val === 'number') nextState.tempC = val;
  } else if (cmd.command === 'SET_POSITION') {
    const val = typeof cmd.payload.position === 'number' ? cmd.payload.position : cmd.payload.value;
    if (typeof val === 'number') nextState.position = val;
  } else {
    Object.assign(nextState, cmd.payload);
  }
  nextState.lastCommand = cmd.command;

  return {
    ack: {
      commandId: cmd.commandId,
      deviceId: cmd.deviceId,
      status: 'SUCCEEDED',
      occurredAtUtc: now,
    },
    nextState,
  };
}

export function buildSimulatedCommandAck(
  device: SimulatorDeviceProfile,
  cmd: DeviceCommandMessage,
): DeviceCommandAckMessage {
  return applySimulatedCommand(device, cmd).ack;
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
    ['LAMP-12A-LR', { deviceId: 'LAMP-12A-LR', deviceCode: 'LAMP-12A-LR', hasDoorSensor: false, online: true, state: { power: true, brightness: 80 } }],
    ['AC-12A-MAIN', { deviceId: 'AC-12A-MAIN', deviceCode: 'AC-12A-MAIN', hasDoorSensor: false, online: true, state: { power: true, tempC: 23, mode: 'COOL' } }],
    ['CURT-12A-BL', { deviceId: 'CURT-12A-BL', deviceCode: 'CURT-12A-BL', hasDoorSensor: false, online: false, state: { position: 50 } }],
    ['SMK-12A-SAF', { deviceId: 'SMK-12A-SAF', deviceCode: 'SMK-12A-SAF', hasDoorSensor: false, online: true, isSafetyCritical: true, state: { armed: true, smokeDetected: false, waterLeakDetected: false } }],
    ['LAMP-12B-LR', { deviceId: 'LAMP-12B-LR', deviceCode: 'LAMP-12B-LR', hasDoorSensor: false, online: true, state: { power: false, brightness: 100 } }],
  ]);

  const client = mqtt.connect(brokerUrl, {
    username,
    password,
    clientId: `avara_sim_${Date.now()}`,
    reconnectPeriod: 3000,
  });

  client.on('connect', () => {
    console.log(`[AVARA IoT Simulator] Connected to MQTT broker (Mode: ${SIMULATOR_INTEGRATION_MODE}, devices=${devices.size})`);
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
        { qos: 1, retain: true },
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

      // Step 1: Send ACKNOWLEDGED immediately for online devices
      if (profile.online) {
        const ackMsg: DeviceCommandAckMessage = {
          commandId: cmd.commandId,
          deviceId: cmd.deviceId,
          status: 'ACKNOWLEDGED',
          occurredAtUtc: new Date().toISOString(),
        };
        client.publish(mqttTopics.deviceEvent(buildingId, cmd.deviceId), JSON.stringify(ackMsg), { qos: 1 });
      }

      // Step 2: Apply command and emit terminal SUCCEEDED/FAILED + DeviceState
      setTimeout(() => {
        const { ack, nextState } = applySimulatedCommand(profile, cmd);
        client.publish(mqttTopics.deviceEvent(buildingId, cmd.deviceId), JSON.stringify(ack), { qos: 1 });

        if (ack.status === 'SUCCEEDED' && nextState) {
          profile.state = nextState;
          const stateMsg: DeviceStateMessage = {
            deviceId: cmd.deviceId,
            integrationMode: SIMULATOR_INTEGRATION_MODE,
            lifecycleStatus: 'ONLINE',
            state: profile.state,
            reportedAtUtc: new Date().toISOString(),
          };
          client.publish(mqttTopics.deviceState(buildingId, cmd.deviceId), JSON.stringify(stateMsg), { qos: 1 });
        }
        console.log(`[AVARA IoT Simulator] Handled ${topic} (${cmd.command}) -> ${ack.status}`);
      }, 60);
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
