import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DatabaseService } from './database.service';
import { PageDto, PetCreateDto, PetUpdateDto } from './dtos';
import { fail, pageView, petView } from './common';
@Injectable()
export class PetsService {
  constructor(private db: DatabaseService) {}
  async owned(userId: string, id: string, manager: any = this.db) {
    const [pet] = await manager.query('SELECT * FROM pets WHERE id=$1 AND user_id=$2', [
      id,
      userId,
    ]);
    if (!pet) fail(404, 'PET_NOT_FOUND', 'Pet not found.');
    return pet;
  }
  async list(userId: string, q: PageDto) {
    const [{ total }] = await this.db.query(
      'SELECT count(*)::int total FROM pets WHERE user_id=$1',
      [userId],
    );
    const pets = await this.db.query(
      'SELECT * FROM pets WHERE user_id=$1 ORDER BY created_at DESC,id LIMIT $2 OFFSET $3',
      [userId, q.limit, (q.page - 1) * q.limit],
    );
    return pageView(pets.map(petView), q.page, q.limit, total);
  }
  async create(userId: string, d: PetCreateDto) {
    return this.db.source.transaction(async (m) => {
      const [pet] = await m.query(
        'INSERT INTO pets(id,user_id,name,species,breed,birth_date,photo_url) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',
        [
          randomUUID(),
          userId,
          d.name,
          d.species,
          d.breed ?? null,
          d.birthDate ?? null,
          d.photoUrl ?? null,
        ],
      );
      await m.query(
        "INSERT INTO notification_rules(pet_id,type) SELECT $1,unnest(ARRAY['low_battery','offline','back_online'])",
        [pet.id],
      );
      return petView(pet);
    });
  }
  async update(userId: string, id: string, d: PetUpdateDto) {
    if (d.name === null || d.species === null)
      fail(400, 'VALIDATION_ERROR', 'Name and species cannot be null.');
    return this.db.source.transaction(async (m) => {
      await m.query('SELECT id FROM pets WHERE id=$1 FOR UPDATE', [id]);
      const p = await this.owned(userId, id, m);
      const [[updated]] = await m.query(
        'UPDATE pets SET name=$3,species=$4,breed=$5,birth_date=$6,photo_url=$7,updated_at=now() WHERE id=$1 AND user_id=$2 RETURNING *',
        [
          id,
          userId,
          d.name ?? p.name,
          d.species ?? p.species,
          d.breed === undefined ? p.breed : d.breed,
          d.birthDate === undefined ? p.birth_date : d.birthDate,
          d.photoUrl === undefined ? p.photo_url : d.photoUrl,
        ],
      );
      return petView(updated);
    });
  }
  async remove(userId: string, id: string) {
    await this.db.source.transaction(async (m) => {
      await m.query('SELECT id FROM pets WHERE id=$1 AND user_id=$2 FOR UPDATE', [id, userId]);
      await this.owned(userId, id, m);
      await m.query(
        "UPDATE push_deliveries SET status='cancelled' WHERE status='pending' AND notification_id IN (SELECT id FROM notifications WHERE pet_id=$1)",
        [id],
      );
      await m.query(
        "UPDATE email_deliveries SET status='cancelled' WHERE status IN ('pending','processing') AND notification_id IN (SELECT id FROM notifications WHERE pet_id=$1)",
        [id],
      );
      await m.query('DELETE FROM pets WHERE id=$1 AND user_id=$2', [id, userId]);
    });
  }
}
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
@Module({ controllers: [PetsController], providers: [PetsService], exports: [PetsService] })
export class PetsModule {}
