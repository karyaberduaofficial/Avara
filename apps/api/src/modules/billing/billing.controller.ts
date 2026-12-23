import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { InvoiceStatus } from '@prisma/client';
import {
  createInvoiceSchema,
  initiateSandboxCheckoutSchema,
  paymentWebhookPayloadSchema,
  recordManualPaymentSchema,
} from '@avara/shared-types';
import type { FastifyRequest } from 'fastify';
import {
  AuthenticatedUser,
  CurrentUser,
  Public,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { parseOrThrow } from '../../common/validation/zod-helper';
import { BillingService } from './billing.service';

@ApiTags('Billing & Payment Idempotency')
@Controller('billing')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @ApiBearerAuth()
  @Get('invoices')
  listInvoices(@CurrentUser() user: AuthenticatedUser, @Query('status') status?: InvoiceStatus) {
    return this.billing.listInvoices(user, status);
  }

  @ApiBearerAuth()
  @Get('invoices/:id')
  getInvoiceDetail(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.billing.getInvoiceDetail(user, id);
  }

  @ApiBearerAuth()
  @RequirePermissions('billing:manage')
  @Post('invoices')
  createInvoice(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(createInvoiceSchema, body);
    return this.billing.createInvoice(user, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @ApiBearerAuth()
  @RequirePermissions('billing:manage')
  @Post('payments')
  recordManualPayment(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(recordManualPaymentSchema, body);
    return this.billing.recordManualPayment(user, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @ApiBearerAuth()
  @RequirePermissions('billing:pay:self')
  @Post('invoices/:id/checkout')
  initiateSandboxCheckout(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(initiateSandboxCheckoutSchema, body ?? {});
    return this.billing.initiateSandboxCheckout(user, id, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @ApiBearerAuth()
  @RequirePermissions('billing:manage')
  @Get('webhook-logs')
  listWebhookLogs() {
    return this.billing.listWebhookLogs();
  }

  /**
   * Public payment gateway callback endpoint protected by HMAC-SHA256 verification & idempotency.
   * Note: Uses raw JSON body bytes captured by Fastify or deterministic JSON serialization fallback.
   */
  @Public()
  @Post('webhooks/:provider')
  @HttpCode(HttpStatus.OK)
  handleWebhook(
    @Param('provider') provider: string,
    @Headers('x-avara-signature') signatureHeader: string | undefined,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string; rawBody?: Buffer },
  ) {
    const parsed = parseOrThrow(paymentWebhookPayloadSchema, body);
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(body);
    return this.billing.processPaymentWebhook({
      provider,
      rawBody,
      signatureHeader,
      payload: parsed,
      meta: { ipAddress: req.ip, requestId: req.avaraRequestId },
    });
  }
}
