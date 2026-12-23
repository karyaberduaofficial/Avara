import { Module } from '@nestjs/common';
import { ResourceScopeService } from '../../common/guards/resource-scope.service';
import { PackagesController } from './packages.controller';
import { PackagesService } from './packages.service';

@Module({
  controllers: [PackagesController],
  providers: [ResourceScopeService, PackagesService],
  exports: [PackagesService],
})
export class PackagesModule {}
