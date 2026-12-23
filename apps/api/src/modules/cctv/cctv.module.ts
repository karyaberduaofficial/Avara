import { Module } from '@nestjs/common';
import { ResourceScopeService } from '../../common/guards/resource-scope.service';
import { ProtectedDemoStreamAdapter } from './camera-stream.adapter';
import { CctvController } from './cctv.controller';
import { CctvService } from './cctv.service';

@Module({
  controllers: [CctvController],
  providers: [ResourceScopeService, ProtectedDemoStreamAdapter, CctvService],
  exports: [CctvService],
})
export class CctvModule {}
