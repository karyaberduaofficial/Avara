import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionKey } from '@avara/shared-types';
import { AuthenticatedUser, REQUIRED_PERMISSIONS_KEY } from '../decorators/auth.decorators';
import { AvaraException } from '../exceptions/avara.exception';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<PermissionKey[]>(
      REQUIRED_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required || required.length === 0) return true;

    const req = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    const user = req.user;
    if (!user) {
      throw new AvaraException('UNAUTHORIZED', 'Autentikasi diperlukan.', HttpStatus.UNAUTHORIZED);
    }

    const hasAll = required.every((perm) => user.permissions.includes(perm));
    if (!hasAll) {
      throw new AvaraException(
        'ACCESS_DENIED',
        'Anda tidak memiliki izin untuk melakukan tindakan ini.',
        HttpStatus.FORBIDDEN,
      );
    }

    return true;
  }
}
