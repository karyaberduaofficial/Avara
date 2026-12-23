import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { PermissionKey, RoleCode } from '@avara/shared-types';
import type { FastifyRequest } from 'fastify';
import { AuthenticatedUser, IS_PUBLIC_KEY } from '../decorators/auth.decorators';
import { AvaraException } from '../exceptions/avara.exception';
import { PrismaService } from '../prisma/prisma.service';

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  email: string;
}

export const ACCESS_COOKIE_NAME = 'avara_access_token';
export const REFRESH_COOKIE_NAME = 'avara_refresh_token';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context
      .switchToHttp()
      .getRequest<FastifyRequest & { user?: AuthenticatedUser; cookies?: Record<string, string> }>();

    const authHeader = req.headers.authorization;
    let token: string | undefined;
    if (authHeader?.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else if (req.cookies?.[ACCESS_COOKIE_NAME]) {
      token = req.cookies[ACCESS_COOKIE_NAME];
    }

    if (!token) {
      throw new AvaraException(
        'UNAUTHORIZED',
        'Autentikasi diperlukan untuk mengakses resource ini.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwtService.verifyAsync<AccessTokenPayload>(token);
    } catch {
      throw new AvaraException(
        'TOKEN_EXPIRED',
        'Sesi telah berakhir atau token tidak valid. Silakan login kembali.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const session = await this.prisma.session.findUnique({
      where: { id: payload.sid },
      include: {
        user: {
          include: {
            userRoles: {
              include: {
                role: {
                  include: {
                    rolePermissions: { include: { permission: true } },
                  },
                },
              },
            },
            unitRelationships: {
              where: { status: 'ACTIVE' },
              select: { unitId: true },
            },
          },
        },
      },
    });

    if (!session || session.revokedAt !== null || session.expiresAt <= new Date()) {
      throw new AvaraException(
        'TOKEN_REVOKED',
        'Sesi tidak lagi aktif atau telah dicabut.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    if (session.user.accountStatus !== 'ACTIVE' || session.user.deletedAt !== null) {
      throw new AvaraException(
        'ACCOUNT_INACTIVE',
        'Akun Anda sedang tidak aktif. Hubungi pengelola gedung.',
        HttpStatus.FORBIDDEN,
      );
    }

    const roles = new Set<RoleCode>();
    const permissions = new Set<PermissionKey>();
    for (const ur of session.user.userRoles) {
      roles.add(ur.role.code as RoleCode);
      for (const rp of ur.role.rolePermissions) {
        permissions.add(rp.permission.key as PermissionKey);
      }
    }

    req.user = {
      id: session.user.id,
      email: session.user.email,
      fullName: session.user.fullName,
      sessionId: session.id,
      roles: [...roles],
      permissions: [...permissions],
      unitIds: [...new Set(session.user.unitRelationships.map((r) => r.unitId))],
    };

    return true;
  }
}
