import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { DeviceCommandStatus, DeviceLifecycleStatus, Prisma } from '@prisma/client';
import {
  mqttTopics,
  type DeviceCommandAckMessage,
  type DeviceCommandMessage,
  type DeviceStateMessage,
} from '@avara/shared-types';
import mqtt, { type MqttClient } from 'mqtt';
import { PrismaService } from '../../common/prisma/prisma.service';
import { getEnv } from '../../config/env';
import { RealtimeService } from '../realtime/realtime.service';

interface CommandWaiter {
  resolve: (result: { status: DeviceCommandStatus; reasonCode?: string | null }) => void;
  timer: NodeJS.Timeout;
}

@Injectable()
export class MqttBridgeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MqttBridgeService.name);
  private client: MqttClient | null = null;
  private connected = false;
  private lastGatewayHealth: Record<string, { status: string; reportedAtUtc: string; integrationMode: string }> = {};
  private readonly waiters = new Map<string, CommandWaiter>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  onModuleInit(): void {
    const env = getEnv();
    if (!env.MQTT_BROKER_URL || !env.MQTT_API_USER || !env.MQTT_API_PASSWORD) {
      this.logger.warn('MQTT_BROKER_URL not configured — IoT commands will run without live MQTT broker.');
      return;
    }

    this.client = mqtt.connect(env.MQTT_BROKER_URL, {
      username: env.MQTT_API_USER,
      password: env.MQTT_API_PASSWORD,
      clientId: `avara_api_${process.pid}_${Date.now()}`,
      reconnectPeriod: 3000,
    });

    this.client.on('connect', () => {
      this.connected = true;
      this.logger.log('Connected to Mosquitto MQTT Broker (ACL enforced)');
      this.client?.subscribe(
        [
          'avara/+/devices/+/state',
          'avara/+/devices/+/event',
          'avara/+/gateway/+/health',
        ],
        { qos: 1 },
      );
    });

    this.client.on('close', () => {
      this.connected = false;
    });

    this.client.on('error', (err) => {
      this.logger.warn(`MQTT error: ${err.message}`);
    });

    this.client.on('message', (topic, rawPayload) => {
      void this.handleMessage(topic, rawPayload.toString('utf8'));
    });
  }

  getHealth() {
    const env = getEnv();
    if (!this.client && env.IOT_IN_PROCESS_SIMULATOR === 'true') {
      return {
        mqttConnected: true,
        gateways: {
          'sim-in-process-gw': {
            status: 'ONLINE',
            integrationMode: 'SIMULATED',
            reportedAtUtc: new Date().toISOString(),
          },
        },
      };
    }
    return {
      mqttConnected: this.connected,
      gateways: this.lastGatewayHealth,
    };
  }

  async publishAndAwaitCommand(params: {
    buildingCode: string;
    deviceCode: string;
    deviceId: string;
    unitId: string | null;
    message: DeviceCommandMessage;
  }): Promise<{ status: DeviceCommandStatus; reasonCode?: string | null }> {
    const env = getEnv();
    if (!this.client || !this.connected) {
      if (env.IOT_IN_PROCESS_SIMULATOR === 'true') {
        return this.executeInProcessSimulatedCommand(params);
      }
      await this.prisma.deviceCommand.update({
        where: { id: params.message.commandId },
        data: { status: DeviceCommandStatus.FAILED, reasonCode: 'MQTT_BROKER_UNAVAILABLE', completedAt: new Date() },
      });
      return { status: DeviceCommandStatus.FAILED, reasonCode: 'MQTT_BROKER_UNAVAILABLE' };
    }

    const topic = mqttTopics.deviceCommand(params.buildingCode, params.deviceCode);

    await this.prisma.deviceCommand.update({
      where: { id: params.message.commandId },
      data: { status: DeviceCommandStatus.SENT },
    });

    this.realtime.emitDeviceCommand({
      commandId: params.message.commandId,
      deviceId: params.deviceId,
      deviceCode: params.deviceCode,
      unitId: params.unitId,
      command: params.message.command,
      status: DeviceCommandStatus.SENT,
      updatedAt: new Date().toISOString(),
    });

    const waitPromise = new Promise<{ status: DeviceCommandStatus; reasonCode?: string | null }>(
      (resolve) => {
        const timer = setTimeout(async () => {
          this.waiters.delete(params.message.commandId);
          try {
            await this.prisma.deviceCommand.updateMany({
              where: {
                id: params.message.commandId,
                status: { in: [DeviceCommandStatus.QUEUED, DeviceCommandStatus.SENT, DeviceCommandStatus.ACKNOWLEDGED] },
              },
              data: {
                status: DeviceCommandStatus.TIMEOUT,
                reasonCode: 'DEVICE_RESPONSE_TIMEOUT',
                completedAt: new Date(),
              },
            });
            this.realtime.emitDeviceCommand({
              commandId: params.message.commandId,
              deviceId: params.deviceId,
              deviceCode: params.deviceCode,
              unitId: params.unitId,
              command: params.message.command,
              status: DeviceCommandStatus.TIMEOUT,
              reasonCode: 'DEVICE_RESPONSE_TIMEOUT',
              updatedAt: new Date().toISOString(),
            });
          } catch {
            // ignore cleanup error
          }
          resolve({ status: DeviceCommandStatus.TIMEOUT, reasonCode: 'DEVICE_RESPONSE_TIMEOUT' });
        }, env.IOT_COMMAND_TIMEOUT_MS);

        this.waiters.set(params.message.commandId, { resolve, timer });
      },
    );

    await new Promise<void>((resolve, reject) => {
      this.client!.publish(topic, JSON.stringify(params.message), { qos: 1 }, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });

    return waitPromise;
  }

  private async executeInProcessSimulatedCommand(params: {
    buildingCode: string;
    deviceCode: string;
    deviceId: string;
    unitId: string | null;
    message: DeviceCommandMessage;
  }): Promise<{ status: DeviceCommandStatus; reasonCode?: string | null }> {
    const device = await this.prisma.device.findUnique({
      where: { id: params.deviceId },
      include: { states: { orderBy: { reportedAt: 'desc' }, take: 1 } },
    });
    const now = new Date();
    if (
      !device ||
      device.integrationMode !== 'SIMULATED' ||
      device.lifecycleStatus !== DeviceLifecycleStatus.ONLINE ||
      device.isSafetyCritical
    ) {
      const reasonCode = device?.isSafetyCritical ? 'SAFETY_DEVICE_PROTECTED' : 'DEVICE_OFFLINE';
      await this.prisma.deviceCommand.update({
        where: { id: params.message.commandId },
        data: { status: DeviceCommandStatus.FAILED, reasonCode, completedAt: now },
      });
      return { status: DeviceCommandStatus.FAILED, reasonCode };
    }

    const prevState =
      device.states[0]?.stateJson && typeof device.states[0].stateJson === 'object'
        ? { ...(device.states[0].stateJson as Record<string, unknown>) }
        : {};
    const cmd = params.message;
    if (cmd.command === 'SET_POWER') {
      if (typeof cmd.payload.value === 'boolean') prevState.power = cmd.payload.value;
      if (typeof cmd.payload.brightness === 'number') prevState.brightness = cmd.payload.brightness;
      if (typeof cmd.payload.tempC === 'number') prevState.tempC = cmd.payload.tempC;
    } else if (cmd.command === 'SET_BRIGHTNESS') {
      const val = typeof cmd.payload.brightness === 'number' ? cmd.payload.brightness : cmd.payload.value;
      if (typeof val === 'number') prevState.brightness = val;
    } else if (cmd.command === 'SET_TEMPERATURE') {
      const val = typeof cmd.payload.tempC === 'number' ? cmd.payload.tempC : cmd.payload.value;
      if (typeof val === 'number') prevState.tempC = val;
    } else if (cmd.command === 'SET_POSITION') {
      const val = typeof cmd.payload.position === 'number' ? cmd.payload.position : cmd.payload.value;
      if (typeof val === 'number') prevState.position = val;
    } else {
      Object.assign(prevState, cmd.payload);
    }
    prevState.lastCommand = cmd.command;

    await this.prisma.$transaction([
      this.prisma.deviceState.create({
        data: {
          deviceId: device.id,
          stateJson: prevState as Prisma.InputJsonValue,
          reportedAt: now,
        },
      }),
      this.prisma.device.update({
        where: { id: device.id },
        data: { lastSeenAt: now },
      }),
      this.prisma.deviceCommand.update({
        where: { id: cmd.commandId },
        data: {
          status: DeviceCommandStatus.SUCCEEDED,
          acknowledgedAt: now,
          completedAt: now,
        },
      }),
    ]);

    this.realtime.emitDeviceState({
      deviceId: device.id,
      deviceCode: device.deviceCode,
      unitId: device.unitId,
      integrationMode: device.integrationMode,
      lifecycleStatus: device.lifecycleStatus,
      state: prevState,
      reportedAt: now.toISOString(),
    });
    this.realtime.emitDeviceCommand({
      commandId: cmd.commandId,
      deviceId: device.id,
      deviceCode: device.deviceCode,
      unitId: device.unitId,
      command: cmd.command,
      status: DeviceCommandStatus.SUCCEEDED,
      updatedAt: now.toISOString(),
    });

    return { status: DeviceCommandStatus.SUCCEEDED, reasonCode: null };
  }

  private async handleMessage(topic: string, raw: string): Promise<void> {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const parts = topic.split('/');
      if (parts[2] === 'gateway' && parts[4] === 'health') {
        const gwId = parts[3] ?? 'unknown';
        this.lastGatewayHealth[gwId] = {
          status: String(parsed.status ?? 'ONLINE'),
          integrationMode: String(parsed.integrationMode ?? 'SIMULATED'),
          reportedAtUtc: String(parsed.reportedAtUtc ?? new Date().toISOString()),
        };
        return;
      }

      if (parts[2] === 'devices' && parts[4] === 'event') {
        await this.handleCommandAck(parsed as unknown as DeviceCommandAckMessage);
        return;
      }

      if (parts[2] === 'devices' && parts[4] === 'state') {
        await this.handleDeviceState(parts[3] ?? '', parsed as unknown as DeviceStateMessage);
      }
    } catch (err) {
      this.logger.warn(`Failed to handle MQTT message on ${topic}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async handleCommandAck(ack: DeviceCommandAckMessage): Promise<void> {
    const cmd = await this.prisma.deviceCommand.findUnique({
      where: { id: ack.commandId },
      include: { device: { select: { id: true, deviceCode: true, unitId: true } } },
    });
    if (!cmd) return;

    const status = ack.status as DeviceCommandStatus;
    const now = new Date();
    const isTerminal =
      status === DeviceCommandStatus.SUCCEEDED ||
      status === DeviceCommandStatus.FAILED ||
      status === DeviceCommandStatus.TIMEOUT ||
      status === DeviceCommandStatus.CANCELLED;

    await this.prisma.deviceCommand.update({
      where: { id: cmd.id },
      data: {
        status,
        reasonCode: ack.reasonCode ?? null,
        ...(status === DeviceCommandStatus.ACKNOWLEDGED ? { acknowledgedAt: now } : {}),
        ...(isTerminal ? { completedAt: now } : {}),
      },
    });

    this.realtime.emitDeviceCommand({
      commandId: cmd.id,
      deviceId: cmd.device.id,
      deviceCode: cmd.device.deviceCode,
      unitId: cmd.device.unitId,
      command: cmd.command,
      status,
      reasonCode: ack.reasonCode ?? null,
      updatedAt: now.toISOString(),
    });

    if (isTerminal) {
      const waiter = this.waiters.get(cmd.id);
      if (waiter) {
        clearTimeout(waiter.timer);
        this.waiters.delete(cmd.id);
        waiter.resolve({ status, reasonCode: ack.reasonCode ?? null });
      }
    }
  }

  private async handleDeviceState(topicDeviceCode: string, msg: DeviceStateMessage): Promise<void> {
    const device = await this.prisma.device.findFirst({
      where: { OR: [{ deviceCode: topicDeviceCode }, { deviceCode: msg.deviceId }] },
    });
    if (!device) return;

    const reportedAt = msg.reportedAtUtc ? new Date(msg.reportedAtUtc) : new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.deviceState.create({
        data: {
          deviceId: device.id,
          stateJson: msg.state as Prisma.InputJsonValue,
          reportedAt,
        },
      });
      await tx.device.update({
        where: { id: device.id },
        data: {
          lastSeenAt: reportedAt,
          lifecycleStatus: (msg.lifecycleStatus as DeviceLifecycleStatus) ?? device.lifecycleStatus,
        },
      });
    });

    this.realtime.emitDeviceState({
      deviceId: device.id,
      deviceCode: device.deviceCode,
      unitId: device.unitId,
      integrationMode: device.integrationMode,
      lifecycleStatus: msg.lifecycleStatus ?? device.lifecycleStatus,
      state: msg.state,
      reportedAt: reportedAt.toISOString(),
    });
  }

  async onModuleDestroy(): Promise<void> {
    for (const waiter of this.waiters.values()) {
      clearTimeout(waiter.timer);
    }
    this.waiters.clear();
    if (this.client) {
      await new Promise<void>((resolve) => this.client!.end(false, {}, () => resolve()));
      this.client = null;
    }
  }
}
