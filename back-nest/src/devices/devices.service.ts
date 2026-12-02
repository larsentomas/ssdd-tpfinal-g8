import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { TransactionExecutor } from '../database/transaction.executor';
import { DevicesRepository } from './devices.repository';

import { OvenbirdGateway } from '../ovenbird/ovenbird.gateway';

import { PetsService } from '../pets/pets.service';

import { PageDto } from '../common/dto/page.dto';
import { EmbedDto } from './dto/embed.dto';

import { fail, pageView, petView } from '../common/views';

@Injectable()
export class DevicesService {
  constructor(
    private transactions: TransactionExecutor,
    private repository: DevicesRepository,
    private ob: OvenbirdGateway,
    private pets: PetsService,
  ) {}
  async pairing(userId: string, label?: string) {
    return this.transactions.run(async (m) => {
      await this.repository.lockPairing([], m);
      await this.repository.expireSessions([], m);
      const active = await this.repository.activeSession([], m);
      if (active.length) fail(409, 'PAIRING_IN_PROGRESS', 'A pairing session is already active.');
      const baseline = await this.ob.devices(),
        started = new Date();
      const code = await this.ob.code(label);
      await this.repository.createSession(
        [randomUUID(), userId, started, code.expiresAt, baseline.map((d) => d.deviceId)],
        m,
      );
      return { code: code.code, expiresAt: code.expiresAt.toISOString() };
    });
  }
  async discover(userId: string) {
    const devices = await this.ob.devices();
    const ambiguous = await this.transactions.run(async (m) => {
      await this.repository.lockPairing([], m);
      const [s] = await this.repository.latestSession([userId], m);
      if (!s) return false;
      const registered = await this.repository.registeredDevices([], m);
      const candidates = devices.filter(
        (d) =>
          d.productId === 'ob.lora.unit' &&
          !s.baseline.includes(d.deviceId) &&
          !registered.some((r: any) => r.device_id === d.deviceId) &&
          new Date(d.createdAt) >= new Date(s.started_at) &&
          new Date(d.createdAt) <= new Date(s.expires_at),
      );
      if (candidates.length > 1) {
        await this.repository.markAmbiguous([s.id], m);
        return true;
      }
      if (candidates.length === 1) {
        await this.repository.registerDevice([candidates[0].deviceId, userId, s.id], m);
        await this.repository.markCompleted([s.id], m);
      } else if (new Date(s.expires_at) <= new Date()) await this.repository.markExpired([s.id], m);
      return false;
    });
    if (ambiguous)
      fail(409, 'PAIRING_AMBIGUOUS', 'Several devices appeared; ownership cannot be established.');
    return devices;
  }
  async list(userId: string, q: PageDto) {
    const cloud = await this.discover(userId);
    const own = await this.repository.listRegistered([userId]);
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
      return await this.transactions.run(async (m) => {
        await this.repository.lockPet([petId], m);
        const pet = await this.pets.owned(userId, petId, m);
        const [device] = await this.repository.lockRegistration([deviceId, userId], m);
        if (!device) fail(404, 'DEVICE_NOT_FOUND', 'Device not found.');
        if (pet.device_id === deviceId) return petView(pet);
        if (pet.device_id) fail(409, 'PET_ALREADY_HAS_DEVICE', 'Pet already has a device.');
        if ((await this.repository.linkedPet([deviceId], m)).length)
          fail(409, 'DEVICE_ALREADY_LINKED', 'Device already linked.');
        await this.repository.clearRuleState([petId], m);
        await this.repository.clearDeviceState([deviceId], m);
        const [updated] = await this.repository.linkPet([petId, deviceId], m);
        return petView(updated);
      });
    } catch (e: any) {
      if (e.code === '23505') fail(409, 'DEVICE_ALREADY_LINKED', 'Device already linked.');
      throw e;
    }
  }
  async unlink(userId: string, petId: string) {
    await this.transactions.run(async (m) => {
      await this.repository.lockPet([petId], m);
      await this.pets.owned(userId, petId, m);
      await this.repository.cancelPushForPet([petId], m);
      await this.repository.cancelEmailForPet([petId], m);
      await this.repository.clearRuleState([petId], m);
      await this.repository.unlinkPet([petId], m);
    });
  }
  async embed(userId: string, d: EmbedDto) {
    const linked = await this.repository.ownedLinkedPets([userId]);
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
