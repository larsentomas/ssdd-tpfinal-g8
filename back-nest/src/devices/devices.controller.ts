import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { DevicesService } from './devices.service';

import { PageDto } from '../common/dto/page.dto';
import { EmbedDto } from './dto/embed.dto';
import { LinkDto } from './dto/link.dto';
import { PairingDto } from './dto/pairing.dto';

import { Public } from '../auth/public.decorator';

@Controller()
export class DevicesController {
  constructor(private devices: DevicesService) {}
  @Post('pairing-codes') pairing(@Req() r: any, @Body() d: PairingDto) {
    return this.devices.pairing(r.user.id, d.label);
  }
  @Get('devices') list(@Req() r: any, @Query() q: PageDto) {
    return this.devices.list(r.user.id, q);
  }
  @Put('pets/:petId/device') link(
    @Req() r: any,
    @Param('petId', ParseUUIDPipe) id: string,
    @Body() d: LinkDto,
  ) {
    return this.devices.link(r.user.id, id, d.deviceId);
  }
  @Delete('pets/:petId/device') @HttpCode(204) unlink(
    @Req() r: any,
    @Param('petId', ParseUUIDPipe) id: string,
  ) {
    return this.devices.unlink(r.user.id, id);
  }
  @Post('embed-token') @HttpCode(200) embed(@Req() r: any, @Body() d: EmbedDto) {
    return this.devices.embed(r.user.id, d);
  }
  @Public() @Get('capabilities') capabilities() {
    return { apiVersion: '1', variants: ['notifications'] };
  }
}
