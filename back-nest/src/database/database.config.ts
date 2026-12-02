import 'dotenv/config';
import { DataSourceOptions } from 'typeorm';
import { entities } from './entities';

import { EmailNotifications1796150000000, InitialSchema1795380000000 } from './migrations/schema';

export const databaseOptions = (): DataSourceOptions => ({
  entities,
  type: 'postgres',
  host: process.env.POSTGRES_HOST ?? '127.0.0.1',
  port: Number(process.env.POSTGRES_PORT ?? 5432),
  database: process.env.POSTGRES_DB ?? 'app',
  username: process.env.POSTGRES_USER ?? 'app',
  password: process.env.POSTGRES_PASSWORD,
  synchronize: false,
  migrations: [InitialSchema1795380000000, EmailNotifications1796150000000],
});
