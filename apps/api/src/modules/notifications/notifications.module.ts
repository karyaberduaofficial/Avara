import { Global, Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { SimulatedPushProviderAdapter } from './push-provider.adapter';

@Global()
@Module({
  controllers: [NotificationsController],
  providers: [SimulatedPushProviderAdapter, NotificationsService],
  exports: [NotificationsService, SimulatedPushProviderAdapter],
})
export class NotificationsModule {}
