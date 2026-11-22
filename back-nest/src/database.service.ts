import { Global, Injectable, Module, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { database } from './database';

@Injectable()
export class DatabaseService implements OnModuleInit, OnApplicationShutdown {
  readonly source = database;
  async onModuleInit() {
    await this.source.initialize();
  }
  async checkConnection() {
    await this.source.query('SELECT 1');
  }
  async onApplicationShutdown() {
    if (this.source.isInitialized) await this.source.destroy();
  }
  async query(sql: string, params: any[] = []): Promise<any[]> {
    const result = await this.source.query(sql, params);
    // PostgreSQL UPDATE/DELETE return [rows, affected] through TypeORM's raw API.
    return Array.isArray(result?.[0]) && typeof result[1] === 'number' ? result[0] : result;
  }
}
@Global()
@Module({ providers: [DatabaseService], exports: [DatabaseService] })
export class DatabaseModule {}
