import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { BookingStatus } from '@prisma/client';
import {
  cancelFacilityBookingSchema,
  createFacilityBookingSchema,
  createFacilitySchema,
  reviewFacilityBookingSchema,
  updateFacilitySchema,
} from '@avara/shared-types';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  AuthenticatedUser,
  CurrentUser,
  Public,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { parseOrThrow } from '../../common/validation/zod-helper';
import { FacilitiesService } from './facilities.service';

@ApiTags('Facilities & Booking')
@ApiBearerAuth()
@Controller()
export class FacilitiesController {
  constructor(private readonly facilities: FacilitiesService) {}

  @Get('facilities')
  listFacilities(@Query('includeInactive') includeInactive?: string) {
    return this.facilities.listFacilities(includeInactive === 'true');
  }

  @Public()
  @Get('facilities/:id/image')
  async getFacilityImage(@Param('id') id: string, @Res() reply: FastifyReply) {
    const img = await this.facilities.getFacilityImage(id);
    reply
      .header('Content-Type', img.contentType)
      .header('Cache-Control', 'public, max-age=300')
      .header('Cross-Origin-Resource-Policy', 'cross-origin')
      .send(img.buffer);
  }

  @RequirePermissions('facilities:manage')
  @Post('facilities')
  createFacility(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(createFacilitySchema, body);
    return this.facilities.createFacility(user, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @RequirePermissions('facilities:manage')
  @Patch('facilities/:id')
  updateFacility(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(updateFacilitySchema, body);
    return this.facilities.updateFacility(user, id, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @Get('facilities/:id/availability')
  getAvailability(@Param('id') id: string, @Query('date') date?: string) {
    return this.facilities.getAvailability(id, date);
  }

  @Get('facility-bookings')
  listBookings(@CurrentUser() user: AuthenticatedUser, @Query('status') status?: BookingStatus) {
    return this.facilities.listBookings(user, status);
  }

  @RequirePermissions('facilities:book:self')
  @Post('facility-bookings')
  createBooking(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(createFacilityBookingSchema, body);
    return this.facilities.createBooking(user, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @Post('facility-bookings/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancelBooking(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(cancelFacilityBookingSchema, body ?? {});
    return this.facilities.cancelBooking(user, id, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @RequirePermissions('facilities:approve')
  @Patch('facility-bookings/:id/review')
  reviewBooking(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(reviewFacilityBookingSchema, body);
    return this.facilities.reviewBooking(user, id, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }
}
