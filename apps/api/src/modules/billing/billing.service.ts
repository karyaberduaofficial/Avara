import crypto from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditResult, InvoiceStatus, PaymentStatus, Prisma } from '@prisma/client';
import type {
  CreateInvoiceInput,
  InitiateSandboxCheckoutInput,
  PaymentWebhookPayloadInput,
  RecordManualPaymentInput,
} from '@avara/shared-types';
import type { AuthenticatedUser } from '../../common/decorators/auth.decorators';
import { AvaraException } from '../../common/exceptions/avara.exception';
import { PrismaService } from '../../common/prisma/prisma.service';
import { getEnv } from '../../config/env';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SandboxPaymentGatewayAdapter } from './payment-gateway.adapter';

interface RequestMeta {
  ipAddress?: string;
  requestId?: string;
}

@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly gateway: SandboxPaymentGatewayAdapter,
  ) {}

  private isBillingStaff(user: AuthenticatedUser): boolean {
    return user.permissions.includes('billing:manage');
  }

  private generateInvoiceNumber(unitCode: string, period: string): string {
    const compact = period.replace('-', '');
    const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
    return `INV-${compact}-${unitCode}-${rand}`;
  }

  /**
   * FR-BILL-001..003: Lists invoices strictly scoped to resident's own billed account
   * (or all building invoices for Building Manager / Super Admin).
   */
  async listInvoices(user: AuthenticatedUser, status?: InvoiceStatus) {
    const isStaff = this.isBillingStaff(user);
    const invoices = await this.prisma.invoice.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(!isStaff ? { billedUserId: user.id } : {}),
      },
      orderBy: [{ dueDate: 'desc' }, { createdAt: 'desc' }],
      include: {
        unit: { select: { id: true, unitCode: true } },
        billedUser: { select: { id: true, fullName: true, email: true } },
        items: true,
        payments: {
          orderBy: { createdAt: 'desc' },
          include: { recordedBy: { select: { id: true, fullName: true } } },
        },
      },
    });

    return invoices.map((inv) => ({
      ...inv,
      remainingAmountIdr: Math.max(0, inv.totalAmountIdr - inv.paidAmountIdr),
    }));
  }

  async getInvoiceDetail(user: AuthenticatedUser, invoiceId: string) {
    const inv = await this.prisma.invoice.findUnique({
      where: { id: invoiceId },
      include: {
        unit: { select: { id: true, unitCode: true } },
        billedUser: { select: { id: true, fullName: true, email: true } },
        items: true,
        payments: {
          orderBy: { createdAt: 'desc' },
          include: {
            payer: { select: { id: true, fullName: true } },
            recordedBy: { select: { id: true, fullName: true } },
          },
        },
      },
    });
    if (!inv) {
      throw new AvaraException('NOT_FOUND', 'Tagihan tidak ditemukan.', HttpStatus.NOT_FOUND);
    }
    if (!this.isBillingStaff(user) && inv.billedUserId !== user.id) {
      throw new AvaraException(
        'ACCESS_DENIED',
        'Anda tidak berwenang melihat tagihan milik penghuni lain.',
        HttpStatus.FORBIDDEN,
      );
    }
    return {
      ...inv,
      remainingAmountIdr: Math.max(0, inv.totalAmountIdr - inv.paidAmountIdr),
    };
  }

  /**
   * FR-BILL-002: Create multi-item invoice computing totals strictly server-side.
   */
  async createInvoice(user: AuthenticatedUser, input: CreateInvoiceInput, meta: RequestMeta) {
    const unit = await this.prisma.unit.findUnique({ where: { id: input.unitId } });
    if (!unit || unit.deletedAt !== null) {
      throw new AvaraException('NOT_FOUND', 'Unit tidak ditemukan.', HttpStatus.NOT_FOUND);
    }
    const billedUser = await this.prisma.user.findUnique({ where: { id: input.billedUserId } });
    if (!billedUser) {
      throw new AvaraException('NOT_FOUND', 'Penghuni tertagih tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    const computedItems = input.items.map((it) => ({
      itemType: it.itemType,
      description: it.description,
      quantity: it.quantity,
      unitPriceIdr: it.unitPriceIdr,
      amountIdr: it.quantity * it.unitPriceIdr,
    }));
    const subtotalIdr = computedItems.reduce((sum, it) => sum + it.amountIdr, 0);

    const invoice = await this.prisma.invoice.create({
      data: {
        invoiceNumber: this.generateInvoiceNumber(unit.unitCode, input.billingPeriod),
        buildingId: unit.buildingId,
        unitId: unit.id,
        billedUserId: billedUser.id,
        billingPeriod: input.billingPeriod,
        dueDate: new Date(input.dueDateUtc),
        subtotalIdr,
        totalAmountIdr: subtotalIdr,
        status: InvoiceStatus.ISSUED,
        notes: input.notes ?? null,
        items: { create: computedItems },
      },
      include: {
        unit: { select: { id: true, unitCode: true } },
        billedUser: { select: { id: true, fullName: true } },
        items: true,
      },
    });

    await this.notifications.notifyUser({
      userId: billedUser.id,
      category: 'ANNOUNCEMENT',
      title: `Tagihan Baru ${invoice.invoiceNumber}`,
      body: `Tagihan periode ${invoice.billingPeriod} untuk Unit ${unit.unitCode} telah diterbitkan. Periksa rincian pada tab Tagihan.`,
      lockScreenSummary: 'Anda memiliki pembaruan tagihan bulanan AVARA Residence.',
      resourceType: 'INVOICE',
      resourceId: invoice.id,
    });

    await this.audit.record({
      actorId: user.id,
      action: 'BILLING_INVOICE_CREATED',
      resourceType: 'INVOICE',
      resourceId: invoice.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: { invoiceNumber: invoice.invoiceNumber, totalAmountIdr: invoice.totalAmountIdr },
    });

    return { ...invoice, remainingAmountIdr: invoice.totalAmountIdr };
  }

  /**
   * FR-BILL-004: Authorized Building Manager / Super Admin records a confirmed manual payment.
   */
  async recordManualPayment(
    user: AuthenticatedUser,
    input: RecordManualPaymentInput,
    meta: RequestMeta,
  ) {
    const existingRef = await this.prisma.payment.findUnique({
      where: { providerReference: input.providerReference },
    });
    if (existingRef) {
      throw new AvaraException(
        'IDEMPOTENCY_CONFLICT',
        `Referensi pembayaran "${input.providerReference}" sudah pernah dicatat.`,
        HttpStatus.CONFLICT,
      );
    }

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.invoiceId}))`;

      const inv = await tx.invoice.findUnique({ where: { id: input.invoiceId } });
      if (!inv) {
        throw new AvaraException('NOT_FOUND', 'Tagihan tidak ditemukan.', HttpStatus.NOT_FOUND);
      }
      if (inv.status === InvoiceStatus.VOID || inv.status === InvoiceStatus.PAID) {
        throw new AvaraException(
          'VALIDATION_ERROR',
          `Tagihan berstatus ${inv.status} tidak dapat menerima pembayaran baru.`,
          HttpStatus.BAD_REQUEST,
        );
      }

      const now = new Date();
      const payment = await tx.payment.create({
        data: {
          invoiceId: inv.id,
          payerUserId: inv.billedUserId,
          recordedByUserId: user.id,
          method: input.method,
          provider: 'MANUAL',
          providerReference: input.providerReference,
          amountIdr: input.amountIdr,
          status: PaymentStatus.CONFIRMED,
          paidAt: now,
          notes: input.notes ?? null,
        },
      });

      const nextPaid = inv.paidAmountIdr + input.amountIdr;
      const nextStatus =
        nextPaid >= inv.totalAmountIdr ? InvoiceStatus.PAID : InvoiceStatus.PARTIALLY_PAID;

      const updatedInv = await tx.invoice.update({
        where: { id: inv.id },
        data: {
          paidAmountIdr: nextPaid,
          status: nextStatus,
          ...(nextStatus === InvoiceStatus.PAID ? { paidAt: now } : {}),
        },
      });

      return { payment, invoice: updatedInv };
    });

    await this.notifications.notifyUser({
      userId: result.invoice.billedUserId,
      category: 'ANNOUNCEMENT',
      title: `Pembayaran Diterima (${result.invoice.invoiceNumber})`,
      body: `Pembayaran manual Rp ${input.amountIdr.toLocaleString('id-ID')} telah dikonfirmasi oleh ${user.fullName}. Status tagihan: ${result.invoice.status}.`,
      lockScreenSummary: 'Pembayaran tagihan AVARA Residence Anda telah dikonfirmasi.',
      resourceType: 'INVOICE',
      resourceId: result.invoice.id,
    });

    await this.audit.record({
      actorId: user.id,
      action: 'BILLING_MANUAL_PAYMENT_RECORDED',
      resourceType: 'INVOICE',
      resourceId: result.invoice.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: {
        providerReference: input.providerReference,
        amountIdr: input.amountIdr,
        invoiceStatus: result.invoice.status,
      },
    });

    return result;
  }

  /**
   * FR-BILL-005: Resident initiates a Sandbox Payment Gateway checkout (merchant-ready adapter).
   */
  async initiateSandboxCheckout(
    user: AuthenticatedUser,
    invoiceId: string,
    input: InitiateSandboxCheckoutInput,
    meta: RequestMeta,
  ) {
    const inv = await this.prisma.invoice.findUnique({ where: { id: invoiceId } });
    if (!inv) {
      throw new AvaraException('NOT_FOUND', 'Tagihan tidak ditemukan.', HttpStatus.NOT_FOUND);
    }
    if (!this.isBillingStaff(user) && inv.billedUserId !== user.id) {
      throw new AvaraException('ACCESS_DENIED', 'Tagihan ini bukan milik akun Anda.', HttpStatus.FORBIDDEN);
    }
    const remaining = Math.max(0, inv.totalAmountIdr - inv.paidAmountIdr);
    if (remaining === 0 || inv.status === InvoiceStatus.PAID || inv.status === InvoiceStatus.VOID) {
      throw new AvaraException('VALIDATION_ERROR', 'Tagihan sudah lunas atau dibatalkan.', HttpStatus.BAD_REQUEST);
    }

    const amountIdr = input.amountIdr ? Math.min(input.amountIdr, remaining) : remaining;
    const session = this.gateway.createSandboxCheckout({
      invoiceNumber: inv.invoiceNumber,
      method: input.method,
      amountIdr,
    });

    const payment = await this.prisma.payment.create({
      data: {
        invoiceId: inv.id,
        payerUserId: user.id,
        method: input.method,
        provider: session.provider,
        providerReference: session.providerReference,
        amountIdr,
        status: PaymentStatus.PENDING,
        notes: 'Inisiasi checkout Sandbox Payment Gateway (menunggu callback terverifikasi HMAC).',
      },
    });

    await this.audit.record({
      actorId: user.id,
      action: 'BILLING_SANDBOX_CHECKOUT_INITIATED',
      resourceType: 'INVOICE',
      resourceId: inv.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: { providerReference: session.providerReference, amountIdr },
    });

    return { payment, checkout: session };
  }

  /**
   * FR-BILL-006 & FR-BILL-007:
   * Payment gateway webhook callback:
   * 1. Verifies HMAC-SHA256 signature via constant-time comparison (`timingSafeEqual`).
   * 2. Rejects tampered/unsigned payloads with 401 WEBHOOK_SIGNATURE_INVALID + logs attempt.
   * 3. Guarantees strict idempotency on repeated callbacks via `payment_webhook_logs (provider, eventId)`
   *    AND `payments.providerReference` inside a PostgreSQL advisory-locked transaction — NEVER double-credits!
   */
  async processPaymentWebhook(params: {
    provider: string;
    rawBody: string;
    signatureHeader: string | undefined;
    payload: PaymentWebhookPayloadInput;
    meta: RequestMeta;
  }) {
    const env = getEnv();
    const providerCode = params.provider.toUpperCase();
    const isValidSig = this.gateway.verifyHmacSignature(
      params.rawBody,
      params.signatureHeader ?? '',
      env.BILLING_WEBHOOK_HMAC_SECRET,
    );

    if (!isValidSig) {
      await this.prisma.paymentWebhookLog.create({
        data: {
          provider: providerCode,
          eventId: `REJECTED_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
          providerReference: params.payload.providerReference,
          signatureValid: false,
          httpStatus: HttpStatus.UNAUTHORIZED,
          processingStatus: 'SIGNATURE_REJECTED',
          payloadJson: params.payload as unknown as Prisma.InputJsonValue,
        },
      });
      await this.audit.record({
        action: 'BILLING_WEBHOOK_SIGNATURE_INVALID',
        resourceType: 'PAYMENT_WEBHOOK',
        resourceId: params.payload.providerReference,
        result: AuditResult.DENIED,
        ipAddress: params.meta.ipAddress,
        requestId: params.meta.requestId,
        metadata: { provider: providerCode, eventId: params.payload.eventId },
      });
      throw new AvaraException(
        'WEBHOOK_SIGNATURE_INVALID',
        'Tanda tangan HMAC webhook pembayaran tidak valid.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    // Serialize by providerReference + eventId to make concurrent duplicate webhooks 100% atomic!
    const lockKey = `webhook:${providerCode}:${params.payload.providerReference}`;
    const outcome = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

      // Idempotency Check #1: Exact (provider, eventId) already logged
      const existingEvent = await tx.paymentWebhookLog.findUnique({
        where: { provider_eventId: { provider: providerCode, eventId: params.payload.eventId } },
      });
      if (existingEvent) {
        return {
          deduplicated: true,
          processingStatus: 'DUPLICATE_IGNORED',
          providerReference: params.payload.providerReference,
        };
      }

      // Find existing payment by providerReference or fallback via invoiceNumber
      let payment = await tx.payment.findUnique({
        where: { providerReference: params.payload.providerReference },
        include: { invoice: true },
      });

      if (!payment && params.payload.invoiceNumber) {
        const inv = await tx.invoice.findUnique({
          where: { invoiceNumber: params.payload.invoiceNumber },
        });
        if (!inv) {
          throw new AvaraException('NOT_FOUND', 'Invoice tidak ditemukan untuk callback ini.', HttpStatus.NOT_FOUND);
        }
        payment = await tx.payment.create({
          data: {
            invoiceId: inv.id,
            payerUserId: inv.billedUserId,
            method: 'VIRTUAL_ACCOUNT_SANDBOX',
            provider: providerCode,
            providerReference: params.payload.providerReference,
            amountIdr: params.payload.amountIdr,
            status: PaymentStatus.PENDING,
          },
          include: { invoice: true },
        });
      }

      if (!payment) {
        throw new AvaraException(
          'NOT_FOUND',
          `Pembayaran dengan referensi ${params.payload.providerReference} tidak ditemukan.`,
          HttpStatus.NOT_FOUND,
        );
      }

      // Idempotency Check #2: Payment already CONFIRMED (even if gateway sent a different eventId!)
      if (payment.status === PaymentStatus.CONFIRMED && params.payload.status === 'CONFIRMED') {
        await tx.paymentWebhookLog.create({
          data: {
            provider: providerCode,
            eventId: params.payload.eventId,
            providerReference: payment.providerReference,
            signatureValid: true,
            httpStatus: HttpStatus.OK,
            processingStatus: 'DUPLICATE_IGNORED',
            payloadJson: params.payload as unknown as Prisma.InputJsonValue,
          },
        });
        return {
          deduplicated: true,
          processingStatus: 'DUPLICATE_IGNORED',
          providerReference: payment.providerReference,
          invoiceId: payment.invoiceId,
          invoiceStatus: payment.invoice.status,
          paidAmountIdr: payment.invoice.paidAmountIdr,
        };
      }

      // Lock invoice row before updating totals
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${payment.invoiceId}))`;
      const freshInv = await tx.invoice.findUniqueOrThrow({ where: { id: payment.invoiceId } });
      const paidAt = params.payload.paidAtUtc ? new Date(params.payload.paidAtUtc) : new Date();

      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: params.payload.status as PaymentStatus,
          ...(params.payload.status === 'CONFIRMED' ? { paidAt } : {}),
        },
      });

      let nextPaid = freshInv.paidAmountIdr;
      let nextInvStatus = freshInv.status;
      if (params.payload.status === 'CONFIRMED') {
        nextPaid = freshInv.paidAmountIdr + params.payload.amountIdr;
        nextInvStatus =
          nextPaid >= freshInv.totalAmountIdr ? InvoiceStatus.PAID : InvoiceStatus.PARTIALLY_PAID;
        await tx.invoice.update({
          where: { id: freshInv.id },
          data: {
            paidAmountIdr: nextPaid,
            status: nextInvStatus,
            ...(nextInvStatus === InvoiceStatus.PAID ? { paidAt } : {}),
          },
        });
      }

      await tx.paymentWebhookLog.create({
        data: {
          provider: providerCode,
          eventId: params.payload.eventId,
          providerReference: payment.providerReference,
          signatureValid: true,
          httpStatus: HttpStatus.OK,
          processingStatus: 'PROCESSED',
          payloadJson: params.payload as unknown as Prisma.InputJsonValue,
        },
      });

      return {
        deduplicated: false,
        processingStatus: 'PROCESSED',
        providerReference: payment.providerReference,
        invoiceId: freshInv.id,
        billedUserId: freshInv.billedUserId,
        invoiceNumber: freshInv.invoiceNumber,
        invoiceStatus: nextInvStatus,
        paidAmountIdr: nextPaid,
      };
    });

    if (!outcome.deduplicated && 'billedUserId' in outcome && outcome.billedUserId) {
      await this.notifications.notifyUser({
        userId: outcome.billedUserId,
        category: 'ANNOUNCEMENT',
        title: `Pembayaran Terverifikasi (${outcome.invoiceNumber})`,
        body: `Callback pembayaran sebesar Rp ${params.payload.amountIdr.toLocaleString('id-ID')} telah terkonfirmasi. Status tagihan: ${outcome.invoiceStatus}.`,
        lockScreenSummary: 'Pembayaran tagihan AVARA Residence Anda telah terkonfirmasi.',
        resourceType: 'INVOICE',
        resourceId: outcome.invoiceId,
      });
    }

    await this.audit.record({
      action: outcome.deduplicated ? 'BILLING_WEBHOOK_DUPLICATE_IGNORED' : 'BILLING_WEBHOOK_PROCESSED',
      resourceType: 'PAYMENT_WEBHOOK',
      resourceId: outcome.providerReference,
      result: AuditResult.SUCCESS,
      ipAddress: params.meta.ipAddress,
      requestId: params.meta.requestId,
      metadata: {
        provider: providerCode,
        eventId: params.payload.eventId,
        processingStatus: outcome.processingStatus,
      },
    });

    return outcome;
  }

  async listWebhookLogs() {
    return this.prisma.paymentWebhookLog.findMany({
      orderBy: { receivedAt: 'desc' },
      take: 50,
    });
  }
}
