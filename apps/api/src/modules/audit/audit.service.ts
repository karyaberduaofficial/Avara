import { Injectable } from '@nestjs/common';
import { AuditResult, Prisma } from '@prisma/client';
import type { AuthenticatedUser } from '../../common/decorators/auth.decorators';
import { PrismaService } from '../../common/prisma/prisma.service';

export interface RecordAuditParams {
  actorId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  result: AuditResult;
  requestId?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Append-only Audit Service (FR-LOG-001..006).
 * Intentionally exposes ONLY append (`record`) and read (`list`) methods — never update or delete.
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(params: RecordAuditParams): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        actorId: params.actorId ?? null,
        action: params.action,
        resourceType: params.resourceType,
        resourceId: params.resourceId ?? null,
        result: params.result,
        requestId: params.requestId ?? null,
        ipAddress: params.ipAddress ?? null,
        metadata: (params.metadata ?? {}) as Prisma.InputJsonValue,
      },
    });
  }

  async list(
    user: AuthenticatedUser,
    query: { page?: number; pageSize?: number; action?: string; result?: AuditResult; mine?: boolean },
  ) {
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 20));
    const canReadAll =
      user.permissions.includes('audit:read:all') ||
      user.permissions.includes('audit:read:scoped');

    const where: Prisma.AuditLogWhereInput = {};
    if (!canReadAll || query.mine) {
      where.actorId = user.id;
    }
    if (query.action) {
      where.action = { contains: query.action, mode: 'insensitive' };
    }
    if (query.result) {
      where.result = query.result;
    }

    const [items, totalItems] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { occurredAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          actor: { select: { id: true, fullName: true, email: true } },
        },
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return {
      items,
      pagination: {
        page,
        pageSize,
        totalItems,
        totalPages: Math.ceil(totalItems / pageSize),
      },
    };
  }
}
