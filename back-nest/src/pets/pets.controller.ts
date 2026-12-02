import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { PetsService } from './pets.service';

import { PageDto } from '../common/dto/page.dto';
import { PetCreateDto } from './dto/create-pet.dto';
import { PetUpdateDto } from './dto/update-pet.dto';

import { petView } from '../common/views';

@Controller('pets')
export class PetsController {
  constructor(private pets: PetsService) {}
  @Get() list(@Req() r: any, @Query() q: PageDto) {
    return this.pets.list(r.user.id, q);
  }
  @Post() create(@Req() r: any, @Body() d: PetCreateDto) {
    return this.pets.create(r.user.id, d);
  }
  @Get(':petId') async get(@Req() r: any, @Param('petId', ParseUUIDPipe) id: string) {
    return petView(await this.pets.owned(r.user.id, id));
  }
  @Patch(':petId') update(
    @Req() r: any,
    @Param('petId', ParseUUIDPipe) id: string,
    @Body() d: PetUpdateDto,
  ) {
    return this.pets.update(r.user.id, id, d);
  }
  @Delete(':petId') @HttpCode(204) remove(
    @Req() r: any,
    @Param('petId', ParseUUIDPipe) id: string,
  ) {
    return this.pets.remove(r.user.id, id);
  }
}
