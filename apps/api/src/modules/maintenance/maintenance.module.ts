import { Module } from '@nestjs/common';
import { ResourceScopeService } from '../../common/guards/resource-scope.service';
import { MaintenanceController } from './maintenance.controller';
import { MaintenanceService } from './maintenance.service';

@Module({
  controllers: [MaintenanceController],
  providers: [ResourceScopeService, MaintenanceService],
  exports: [MaintenanceService],
})
export class MaintenanceModule {}
