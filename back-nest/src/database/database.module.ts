import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { databaseOptions } from './database.config';
import { TransactionExecutor } from './transaction.executor';
@Global()
@Module({
  imports: [TypeOrmModule.forRootAsync({ useFactory: databaseOptions })],
  providers: [TransactionExecutor],
  exports: [TransactionExecutor],
})
export class DatabaseModule {}
