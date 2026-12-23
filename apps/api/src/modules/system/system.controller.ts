import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
  Public,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RedisService } from '../../common/redis/redis.service';
import { getEnv } from '../../config/env';

@ApiTags('System & Overview')
@Controller()
export class SystemController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Public()
  @Get('healthz')
  async healthz() {
    const startedAt = Date.now();
    await this.prisma.$queryRaw`SELECT 1`;
    const redisPing = await this.redis.ping();
    return {
      status: 'ok',
      service: 'avara-core-api',
      database: 'connected',
      redis: redisPing === 'PONG' ? 'connected' : 'degraded',
      latencyMs: Date.now() - startedAt,
      utcNow: new Date().toISOString(),
    };
  }

  @Public()
  @Get('app-config')
  appConfig() {
    const env = getEnv();
    return {
      propertyName: 'AVARA Residence',
      environment: env.APP_ENV,
      timezone: env.APP_TIMEZONE,
      mobile: {
        minSupportedVersion: '0.1.0',
        latestVersion: '0.1.0',
        forceUpdate: false,
        softUpdateRecommended: false,
      },
      emergency: {
        securityDeskExtension: 'Ext. 911 — Pos Keamanan Lobby Utama',
        lifeSafetyDisclaimer:
          'Aplikasi AVARA Living tidak menggantikan sistem fire alarm, fire suppression, maupun jalur evakuasi darurat bangunan.',
      },
      featureFlags: {
        smartDoorAccessMode: 'SIMULATED',
        iotControlMode: 'SIMULATED',
        cctvMode: 'DEMO_MEDIA',
        nfcIosHceSupported: false,
      },
    };
  }

  @ApiBearerAuth()
  @RequirePermissions('units:read:scoped')
  @Get('overview')
  async overview(@CurrentUser() user: AuthenticatedUser) {
    const isStaffAll =
      user.roles.includes('SUPER_ADMIN') ||
      user.roles.includes('BUILDING_MANAGER') ||
      user.roles.includes('RECEPTIONIST');

    const unitWhere = isStaffAll ? { deletedAt: null } : { id: { in: user.unitIds }, deletedAt: null };

    const [building, units, activeLeases, activeUsers, recentAudits] = await Promise.all([
      this.prisma.building.findFirst({
        include: {
          _count: { select: { floors: true, areas: true, units: true } },
        },
      }),
      this.prisma.unit.findMany({
        where: unitWhere,
        orderBy: { unitCode: 'asc' },
        select: {
          id: true,
          unitCode: true,
          occupancyMode: true,
          status: true,
          floor: { select: { floorNumber: true, name: true } },
        },
      }),
      isStaffAll
        ? this.prisma.lease.count({ where: { status: 'ACTIVE' } })
        : this.prisma.lease.count({ where: { status: 'ACTIVE', unitId: { in: user.unitIds } } }),
      isStaffAll ? this.prisma.user.count({ where: { accountStatus: 'ACTIVE', deletedAt: null } }) : 1,
      this.prisma.auditLog.findMany({
        where: user.permissions.includes('audit:read:all') || user.permissions.includes('audit:read:scoped')
          ? {}
          : { actorId: user.id },
        orderBy: { occurredAt: 'desc' },
        take: 10,
        include: { actor: { select: { fullName: true, email: true } } },
      }),
    ]);

    const occupancySummary = {
      TENANT_OCCUPIED: units.filter((u) => u.occupancyMode === 'TENANT_OCCUPIED').length,
      OWNER_OCCUPIED: units.filter((u) => u.occupancyMode === 'OWNER_OCCUPIED').length,
      VACANT: units.filter((u) => u.occupancyMode === 'VACANT').length,
      UNDER_HANDOVER: units.filter((u) => u.occupancyMode === 'UNDER_HANDOVER').length,
    };

    return {
      building: building
        ? {
            id: building.id,
            code: building.code,
            name: building.name,
            timezone: building.timezone,
            address: building.address,
            counts: building._count,
          }
        : null,
      metrics: {
        scopedUnitsCount: units.length,
        activeLeasesCount: activeLeases,
        activeAccountsCount: activeUsers,
        occupancySummary,
      },
      units,
      recentAudits,
    };
  }
}
