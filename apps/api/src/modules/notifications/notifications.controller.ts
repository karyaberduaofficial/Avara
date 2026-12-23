import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { createAnnouncementSchema } from '@avara/shared-types';
import type { FastifyRequest } from 'fastify';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { parseOrThrow } from '../../common/validation/zod-helper';
import { NotificationsService } from './notifications.service';

@ApiTags('Notifications & Announcements')
@ApiBearerAuth()
@Controller()
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get('notifications')
  listNotifications(@CurrentUser() user: AuthenticatedUser, @Query('unreadOnly') unreadOnly?: string) {
    return this.notifications.listUserNotifications(user, unreadOnly === 'true');
  }

  @Patch('notifications/:id/read')
  markRead(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.notifications.markAsRead(user, id);
  }

  @Post('notifications/read-all')
  @HttpCode(HttpStatus.OK)
  markAllRead(@CurrentUser() user: AuthenticatedUser) {
    return this.notifications.markAllAsRead(user);
  }

  @RequirePermissions('announcements:read')
  @Get('announcements')
  listAnnouncements(@CurrentUser() user: AuthenticatedUser) {
    return this.notifications.listAnnouncements(user);
  }

  @RequirePermissions('announcements:publish')
  @Post('announcements')
  publishAnnouncement(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(createAnnouncementSchema, body);
    return this.notifications.publishAnnouncement(user, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }
}
