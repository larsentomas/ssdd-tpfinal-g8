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
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DatabaseService } from './database.service';
import { OvenbirdGateway } from './ovenbird';
import { PetsModule, PetsService } from './pets';
import { EmbedDto, LinkDto, PageDto, PairingDto } from './dtos';
import { fail, pageView, petView } from './common';
import { Public } from './auth';
@Injectable()
export class DevicesService {
  constructor(
    private db: DatabaseService,
    private ob: OvenbirdGateway,
    private pets: PetsService,
  ) {}
  async pairing(userId: string, label?: string) {
    return this.db.source.transaction(async (m) => {
      await m.query('SELECT pg_advisory_xact_lock(8001)');
      await m.query(
        "UPDATE pairing_sessions SET status='expired' WHERE status='active' AND expires_at<=now()",
      );
      const active = await m.query("SELECT id FROM pairing_sessions WHERE status='active'");
      if (active.length) fail(409, 'PAIRING_IN_PROGRESS', 'A pairing session is already active.');
      const baseline = await this.ob.devices(),
        started = new Date();
      const code = await this.ob.code(label);
      await m.query(
        "INSERT INTO pairing_sessions(id,user_id,started_at,expires_at,status,baseline) VALUES($1,$2,$3,$4,'active',$5)",
        [
          randomUUID(),
          userId,
          started,
          code.expiresAt,
          JSON.stringify(baseline.map((d) => d.deviceId)),
        ],
      );
      return { code: code.code, expiresAt: code.expiresAt.toISOString() };
    });
  }
  async discover(userId: string) {
    const devices = await this.ob.devices();
    const ambiguous = await this.db.source.transaction(async (m) => {
      await m.query('SELECT pg_advisory_xact_lock(8001)');
      const [s] = await m.query(
        "SELECT * FROM pairing_sessions WHERE user_id=$1 AND status IN ('active','expired') ORDER BY started_at DESC LIMIT 1",
        [userId],
      );
      if (!s) return false;
      const registered = await m.query('SELECT device_id FROM device_registrations');
      const candidates = devices.filter(
        (d) =>
          d.productId === 'ob.lora.unit' &&
          !s.baseline.includes(d.deviceId) &&
          !registered.some((r: any) => r.device_id === d.deviceId) &&
          new Date(d.createdAt) >= new Date(s.started_at) &&
          new Date(d.createdAt) <= new Date(s.expires_at),
      );
      if (candidates.length > 1) {
        await m.query("UPDATE pairing_sessions SET status='ambiguous' WHERE id=$1", [s.id]);
        return true;
      }
      if (candidates.length === 1) {
        await m.query(
          'INSERT INTO device_registrations(device_id,user_id,session_id) VALUES($1,$2,$3)',
          [candidates[0].deviceId, userId, s.id],
        );
        await m.query("UPDATE pairing_sessions SET status='completed' WHERE id=$1", [s.id]);
      } else if (new Date(s.expires_at) <= new Date())
        await m.query("UPDATE pairing_sessions SET status='expired' WHERE id=$1", [s.id]);
      return false;
    });
    if (ambiguous)
      fail(409, 'PAIRING_AMBIGUOUS', 'Several devices appeared; ownership cannot be established.');
    return devices;
  }
  async list(userId: string, q: PageDto) {
    const cloud = await this.discover(userId);
    const own = await this.db.query(
      'SELECT r.device_id,p.id pet_id FROM device_registrations r LEFT JOIN pets p ON p.device_id=r.device_id WHERE r.user_id=$1',
      [userId],
    );
    const data = cloud
      .filter((d) => own.some((r) => r.device_id === d.deviceId))
      .map((d) => ({
        deviceId: d.deviceId,
        name: d.name,
        productId: d.productId,
        online: d.online,
        lastSeenAt: d.lastSeenAt ? new Date(d.lastSeenAt).toISOString() : null,
        petId: own.find((r) => r.device_id === d.deviceId)?.pet_id ?? null,
      }))
      .sort((a, b) => a.deviceId.localeCompare(b.deviceId));
    return pageView(
      data.slice((q.page - 1) * q.limit, q.page * q.limit),
      q.page,
      q.limit,
      data.length,
    );
  }
  async link(userId: string, petId: string, deviceId: string) {
    await this.pets.owned(userId, petId);
    const cloud = await this.discover(userId);
    if (!cloud.some((d) => d.deviceId === deviceId && d.productId === 'ob.lora.unit'))
      fail(404, 'DEVICE_NOT_FOUND', 'Device not found.');
    try {
      return await this.db.source.transaction(async (m) => {
        await m.query('SELECT id FROM pets WHERE id=$1 FOR UPDATE', [petId]);
        const pet = await this.pets.owned(userId, petId, m);
        const [device] = await m.query(
          'SELECT * FROM device_registrations WHERE device_id=$1 AND user_id=$2 FOR UPDATE',
          [deviceId, userId],
        );
        if (!device) fail(404, 'DEVICE_NOT_FOUND', 'Device not found.');
        if (pet.device_id === deviceId) return petView(pet);
        if (pet.device_id) fail(409, 'PET_ALREADY_HAS_DEVICE', 'Pet already has a device.');
        if ((await m.query('SELECT id FROM pets WHERE device_id=$1', [deviceId])).length)
          fail(409, 'DEVICE_ALREADY_LINKED', 'Device already linked.');
        await m.query('DELETE FROM rule_states WHERE pet_id=$1', [petId]);
        await m.query('DELETE FROM device_states WHERE device_id=$1', [deviceId]);
        const [[updated]] = await m.query(
          'UPDATE pets SET device_id=$2,updated_at=now() WHERE id=$1 RETURNING *',
          [petId, deviceId],
        );
        return petView(updated);
      });
    } catch (e: any) {
      if (e.code === '23505') fail(409, 'DEVICE_ALREADY_LINKED', 'Device already linked.');
      throw e;
    }
  }
  async unlink(userId: string, petId: string) {
    await this.db.source.transaction(async (m) => {
      await m.query('SELECT id FROM pets WHERE id=$1 FOR UPDATE', [petId]);
      await this.pets.owned(userId, petId, m);
      await m.query(
        "UPDATE push_deliveries SET status='cancelled' WHERE status='pending' AND notification_id IN (SELECT id FROM notifications WHERE pet_id=$1)",
        [petId],
      );
      await m.query(
        "UPDATE email_deliveries SET status='cancelled' WHERE status IN ('pending','processing') AND notification_id IN (SELECT id FROM notifications WHERE pet_id=$1)",
        [petId],
      );
      await m.query('DELETE FROM rule_states WHERE pet_id=$1', [petId]);
      await m.query('UPDATE pets SET device_id=null,updated_at=now() WHERE id=$1', [petId]);
    });
  }
  async embed(userId: string, d: EmbedDto) {
    const linked = await this.db.query(
      'SELECT id,device_id FROM pets WHERE user_id=$1 AND device_id IS NOT NULL',
      [userId],
    );
    let ids = d.deviceIds;
    if (d.petId) {
      const pet = await this.pets.owned(userId, d.petId);
      if (!pet.device_id) fail(409, 'NO_LINKED_DEVICES', 'Pet has no linked device.');
      if (ids && (ids.length !== 1 || ids[0] !== pet.device_id))
        fail(400, 'DEVICE_SELECTION_MISMATCH', 'petId and deviceIds must agree.');
      ids = [pet.device_id];
    }
    ids ??= linked.map((p) => p.device_id);
    if (!ids.length) fail(409, 'NO_LINKED_DEVICES', 'No linked devices.');
    if (ids.length > 50) fail(400, 'TOO_MANY_DEVICES', 'Select at most 50 devices.');
    if (ids.some((id) => !linked.some((p) => p.device_id === id)))
      fail(403, 'DEVICE_FORBIDDEN', 'A selected device does not belong to you.');
    const token = await this.ob.embed(ids, d.ttlS ?? 900);
    return { token: token.token, expiresAt: token.expiresAt.toISOString() };
  }
}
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
@Module({ imports: [PetsModule], controllers: [DevicesController], providers: [DevicesService] })
export class DevicesModule {}
