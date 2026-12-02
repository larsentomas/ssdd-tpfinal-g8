import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { HealthRepository } from './health.repository';
@Injectable()
export class HealthService {
  constructor(private readonly repository: HealthRepository) {}
  async check() {
    try {
      await this.repository.ping();
      return { status: 'ok', database: 'up' };
    } catch {
      throw new ServiceUnavailableException({ status: 'error', database: 'down' });
    }
  }
}
