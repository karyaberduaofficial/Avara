import { Module } from '@nestjs/common';
import { ResourceScopeService } from '../../common/guards/resource-scope.service';
import { VisitorsController } from './visitors.controller';
import { VisitorsService } from './visitors.service';

@Module({
  controllers: [VisitorsController],
  providers: [ResourceScopeService, VisitorsService],
  exports: [VisitorsService],
})
export class VisitorsModule {}
