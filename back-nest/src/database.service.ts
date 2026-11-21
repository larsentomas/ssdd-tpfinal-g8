import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly pool: Pool;

  constructor(config: ConfigService) {
    this.pool = new Pool({
      host: config.get('POSTGRES_HOST', '127.0.0.1'),
      port: Number(config.get('POSTGRES_PORT', '5432')),
      database: config.get('POSTGRES_DB', 'app'),
      user: config.get('POSTGRES_USER', 'app'),
      password: config.getOrThrow<string>('POSTGRES_PASSWORD'),
      connectionTimeoutMillis: 3000,
      query_timeout: 3000,
    });

    const logger = new Logger(DatabaseService.name);
    this.pool.on('error', (error) => logger.error(error.message, error.stack));
  }

  async checkConnection(): Promise<void> {
    await this.pool.query('SELECT 1');
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
