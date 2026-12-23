import { Module } from '@nestjs/common';
import { ResourceScopeService } from '../../common/guards/resource-scope.service';
import { FacilitiesController } from './facilities.controller';
import { FacilitiesService } from './facilities.service';

@Module({
  controllers: [FacilitiesController],
  providers: [ResourceScopeService, FacilitiesService],
  exports: [FacilitiesService],
})
export class FacilitiesModule {}
