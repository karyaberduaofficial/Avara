import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { GlobalExceptionFilter } from './common/exceptions/global-exception.filter';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { EnvelopeInterceptor } from './common/interceptors/envelope.interceptor';
import { PrismaModule } from './common/prisma/prisma.module';
import { RedisModule } from './common/redis/redis.module';
import { AccessModule } from './modules/access/access.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { IotModule } from './modules/iot/iot.module';
import { LeasesModule } from './modules/leases/leases.module';
import { RealtimeModule } from './modules/realtime/realtime.module';
import { ResidentsModule } from './modules/residents/residents.module';
import { SystemModule } from './modules/system/system.module';
import { UnitsModule } from './modules/units/units.module';

@Module({
  imports: [
    PrismaModule,
    RedisModule,
    AuditModule,
    AuthModule,
    RealtimeModule,
    SystemModule,
    ResidentsModule,
    UnitsModule,
    LeasesModule,
    AccessModule,
    IotModule,
  ],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: EnvelopeInterceptor },
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule {}
