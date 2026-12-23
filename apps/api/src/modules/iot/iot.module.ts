import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { IotController } from './iot.controller';
import { IotService } from './iot.service';
import { MqttBridgeService } from './mqtt-bridge.service';

@Module({
  imports: [AuthModule],
  controllers: [IotController],
  providers: [MqttBridgeService, IotService],
  exports: [IotService, MqttBridgeService],
})
export class IotModule {}
