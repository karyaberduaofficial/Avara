import { Module } from '@nestjs/common';
import { SimulatedNfcCredentialAdapter } from '../../adapters/nfc-access.adapter';
import { SimulatedSmartLockAdapter } from '../../adapters/simulated-smart-lock.adapter';
import { AuthModule } from '../auth/auth.module';
import { AccessController } from './access.controller';
import { AccessService } from './access.service';

@Module({
  imports: [AuthModule],
  controllers: [AccessController],
  providers: [AccessService, SimulatedSmartLockAdapter, SimulatedNfcCredentialAdapter],
  exports: [AccessService, SimulatedSmartLockAdapter],
})
export class AccessModule {}
