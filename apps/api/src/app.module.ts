import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { GlobalExceptionFilter } from './common/exceptions/global-exception.filter';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { EnvelopeInterceptor } from './common/interceptors/envelope.interceptor';
import { PrismaModule } from './common/prisma/prisma.module';
import { RedisModule } from './common/redis/redis.module';
import { StorageModule } from './common/storage/storage.module';
import { AccessModule } from './modules/access/access.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { BillingModule } from './modules/billing/billing.module';
import { CctvModule } from './modules/cctv/cctv.module';
import { FacilitiesModule } from './modules/facilities/facilities.module';
import { IncidentsModule } from './modules/incidents/incidents.module';
import { IotModule } from './modules/iot/iot.module';
import { LeasesModule } from './modules/leases/leases.module';
import { MaintenanceModule } from './modules/maintenance/maintenance.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { PackagesModule } from './modules/packages/packages.module';
import { RealtimeModule } from './modules/realtime/realtime.module';
import { ResidentsModule } from './modules/residents/residents.module';
import { SystemModule } from './modules/system/system.module';
import { UnitsModule } from './modules/units/units.module';
import { VisitorsModule } from './modules/visitors/visitors.module';

@Module({
  imports: [
    PrismaModule,
    RedisModule,
    StorageModule,
    AuditModule,
    AuthModule,
    RealtimeModule,
    NotificationsModule,
    SystemModule,
    ResidentsModule,
    UnitsModule,
    LeasesModule,
    AccessModule,
    IotModule,
    MaintenanceModule,
    PackagesModule,
    VisitorsModule,
    FacilitiesModule,
    IncidentsModule,
    CctvModule,
    BillingModule,
  ],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: EnvelopeInterceptor },
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule {}
