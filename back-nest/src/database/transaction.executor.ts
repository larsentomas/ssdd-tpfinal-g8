import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
export type TransactionContext = EntityManager;
@Injectable()
export class TransactionExecutor {
  constructor(private readonly source: DataSource) {}
  run<T>(work: (context: TransactionContext) => Promise<T>): Promise<T> {
    return this.source.transaction(work);
  }
}
