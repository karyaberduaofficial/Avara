import { Module } from '@nestjs/common';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { SandboxPaymentGatewayAdapter } from './payment-gateway.adapter';

@Module({
  controllers: [BillingController],
  providers: [SandboxPaymentGatewayAdapter, BillingService],
  exports: [BillingService, SandboxPaymentGatewayAdapter],
})
export class BillingModule {}
