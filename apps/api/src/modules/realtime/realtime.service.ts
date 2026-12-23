import type { Server as HttpServer } from 'node:http';
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Server as SocketIoServer } from 'socket.io';
import { ACCESS_COOKIE_NAME, type AccessTokenPayload } from '../../common/guards/jwt-auth.guard';
import { PrismaService } from '../../common/prisma/prisma.service';
import { getEnv } from '../../config/env';

export interface RealtimeAccessEventPayload {
  id: string;
  accessPointId: string;
  accessPointName: string;
  unitId: string | null;
  userId: string | null;
  actorName: string | null;
  method: string;
  decision: string;
  progress: string;
  hasDoorSensor: boolean;
  reasonCode: string;
  integrationMode: string;
  occurredAt: string;
}

export interface RealtimeDeviceStatePayload {
  deviceId: string;
  deviceCode: string;
  unitId: string | null;
  integrationMode: string;
  lifecycleStatus: string;
  state: Record<string, unknown>;
  reportedAt: string;
}

export interface RealtimeDeviceCommandPayload {
  commandId: string;
  deviceId: string;
  deviceCode: string;
  unitId: string | null;
  command: string;
  status: string;
  reasonCode?: string | null;
  updatedAt: string;
}

export interface RealtimeNotificationPayload {
  id: string;
  userId: string;
  category: string;
  title: string;
  lockScreenSummary: string;
  isCritical: boolean;
  resourceType: string | null;
  resourceId: string | null;
  createdAt: string;
}

export interface RealtimeIncidentPayload {
  id: string;
  category: string;
  severity: string;
  locationLabel: string;
  status: string;
  reporterName: string;
  createdAt: string;
}

@Injectable()
export class RealtimeService implements OnModuleDestroy {
  private readonly logger = new Logger(RealtimeService.name);
  private io: SocketIoServer | null = null;

  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  attach(httpServer: HttpServer): void {
    const env = getEnv();
    const allowedOrigins = env.CORS_ALLOWED_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    this.io = new SocketIoServer(httpServer, {
      path: '/ws/events',
      cors: {
        origin: allowedOrigins.length > 0 ? allowedOrigins : true,
        credentials: true,
      },
    });

    this.io.use(async (socket, next) => {
      try {
        const authToken =
          typeof socket.handshake.auth?.token === 'string'
            ? socket.handshake.auth.token
            : this.extractCookie(socket.handshake.headers.cookie, ACCESS_COOKIE_NAME);

        if (!authToken) {
          return next(new Error('UNAUTHORIZED'));
        }

        const payload = await this.jwtService.verifyAsync<AccessTokenPayload>(authToken);
        const session = await this.prisma.session.findUnique({
          where: { id: payload.sid },
          include: {
            user: {
              include: {
                userRoles: { include: { role: true } },
                unitRelationships: { where: { status: 'ACTIVE' }, select: { unitId: true } },
              },
            },
          },
        });

        if (!session || session.revokedAt !== null || session.user.accountStatus !== 'ACTIVE') {
          return next(new Error('TOKEN_REVOKED'));
        }

        const roles = session.user.userRoles.map((ur) => ur.role.code);
        socket.data.userId = session.user.id;
        socket.data.roles = roles;
        socket.data.unitIds = session.user.unitRelationships.map((r) => r.unitId);
        return next();
      } catch {
        return next(new Error('UNAUTHORIZED'));
      }
    });

    this.io.on('connection', (socket) => {
      const userId = socket.data.userId as string;
      const roles = (socket.data.roles as string[]) ?? [];
      const unitIds = (socket.data.unitIds as string[]) ?? [];

      void socket.join(`user:${userId}`);
      for (const unitId of unitIds) {
        void socket.join(`unit:${unitId}`);
      }
      if (
        roles.includes('SUPER_ADMIN') ||
        roles.includes('BUILDING_MANAGER') ||
        roles.includes('SECURITY')
      ) {
        void socket.join('staff:events');
      }
    });

    this.logger.log('WebSocket Realtime Gateway attached on /ws/events');
  }

  emitAccessEvent(payload: RealtimeAccessEventPayload): void {
    if (!this.io) return;
    let emitter = this.io.to('staff:events');
    if (payload.userId) {
      emitter = emitter.to(`user:${payload.userId}`);
    }
    if (payload.unitId) {
      emitter = emitter.to(`unit:${payload.unitId}`);
    }
    emitter.emit('access:event', payload);
  }

  emitDeviceState(payload: RealtimeDeviceStatePayload): void {
    if (!this.io) return;
    let emitter = this.io.to('staff:events');
    if (payload.unitId) {
      emitter = emitter.to(`unit:${payload.unitId}`);
    }
    emitter.emit('device:state', payload);
  }

  emitDeviceCommand(payload: RealtimeDeviceCommandPayload): void {
    if (!this.io) return;
    let emitter = this.io.to('staff:events');
    if (payload.unitId) {
      emitter = emitter.to(`unit:${payload.unitId}`);
    }
    emitter.emit('device:command', payload);
  }

  emitNotification(payload: RealtimeNotificationPayload): void {
    if (!this.io) return;
    this.io.to(`user:${payload.userId}`).emit('notification:new', payload);
  }

  emitIncident(payload: RealtimeIncidentPayload): void {
    if (!this.io) return;
    this.io.to('staff:events').emit('incident:event', payload);
  }

  private extractCookie(cookieHeader: string | undefined, name: string): string | undefined {
    if (!cookieHeader) return undefined;
    for (const part of cookieHeader.split(';')) {
      const [k, ...rest] = part.trim().split('=');
      if (k === name) return decodeURIComponent(rest.join('='));
    }
    return undefined;
  }

  async onModuleDestroy(): Promise<void> {
    if (this.io) {
      await this.io.close();
      this.io = null;
    }
  }
}
