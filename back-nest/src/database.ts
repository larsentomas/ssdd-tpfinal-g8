import 'reflect-metadata';
import 'dotenv/config';
import { DataSource, MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1795380000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE users (id uuid PRIMARY KEY, email text NOT NULL UNIQUE, password_hash text NOT NULL, name text NOT NULL, phone text);
      CREATE TABLE pets (id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id), name text NOT NULL, species text NOT NULL, breed text, birth_date text, photo_url text, device_id text UNIQUE, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
      CREATE INDEX pets_owner ON pets(user_id);
      CREATE TABLE pairing_sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id), started_at timestamptz NOT NULL, expires_at timestamptz NOT NULL, status text NOT NULL, baseline jsonb NOT NULL DEFAULT '[]');
      CREATE UNIQUE INDEX one_pairing_session ON pairing_sessions ((true)) WHERE status = 'active';
      CREATE TABLE device_registrations (device_id text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id), session_id uuid REFERENCES pairing_sessions(id), created_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE notification_settings (user_id uuid PRIMARY KEY REFERENCES users(id), timezone text NOT NULL DEFAULT 'America/Argentina/Buenos_Aires', quiet jsonb NOT NULL DEFAULT '{"enabled":false,"start":"22:00","end":"08:00"}');
      CREATE TABLE notification_rules (pet_id uuid NOT NULL REFERENCES pets(id) ON DELETE CASCADE, type text NOT NULL CHECK(type IN ('low_battery','offline','back_online')), enabled boolean NOT NULL DEFAULT true, push boolean NOT NULL DEFAULT false, threshold integer NOT NULL DEFAULT 20, delay_seconds integer NOT NULL DEFAULT 30, cooldown_seconds integer NOT NULL DEFAULT 300, PRIMARY KEY(pet_id,type));
      CREATE TABLE device_states (device_id text PRIMARY KEY, state jsonb NOT NULL DEFAULT '{}');
      CREATE TABLE rule_states (pet_id uuid PRIMARY KEY REFERENCES pets(id) ON DELETE CASCADE, state jsonb NOT NULL DEFAULT '{}');
      CREATE TABLE processed_events (id text PRIMARY KEY, received_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE notifications (id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id), pet_id uuid REFERENCES pets(id) ON DELETE SET NULL, pet_name text NOT NULL, device_id text NOT NULL, type text NOT NULL, message text NOT NULL, context jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), read_at timestamptz);
      CREATE INDEX notifications_feed ON notifications(user_id,created_at DESC,id);
      CREATE TABLE push_subscriptions (id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id), endpoint text NOT NULL UNIQUE, keys jsonb NOT NULL);
      CREATE TABLE push_deliveries (id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id), subscription_id uuid NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE, notification_id uuid NOT NULL REFERENCES notifications(id) ON DELETE CASCADE, status text NOT NULL DEFAULT 'pending', attempts integer NOT NULL DEFAULT 0, next_attempt_at timestamptz NOT NULL DEFAULT now(), deferred boolean NOT NULL DEFAULT false, delivery_tag text, UNIQUE(subscription_id,notification_id));
      CREATE INDEX push_pending ON push_deliveries(next_attempt_at) WHERE status='pending';
    `);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query(
      'DROP TABLE push_deliveries,push_subscriptions,notifications,processed_events,rule_states,device_states,notification_rules,notification_settings,device_registrations,pairing_sessions,pets,users',
    );
  }
}

export class EmailNotifications1796150000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE notification_rules ADD COLUMN email boolean NOT NULL DEFAULT false;
      CREATE TABLE email_deliveries (
        id uuid PRIMARY KEY,
        user_id uuid NOT NULL REFERENCES users(id),
        notification_id uuid NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
        status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','sent','failed','cancelled')),
        attempts integer NOT NULL DEFAULT 0,
        next_attempt_at timestamptz NOT NULL DEFAULT now(),
        deferred boolean NOT NULL DEFAULT false,
        claimed_at timestamptz,
        UNIQUE(user_id,notification_id)
      );
      CREATE INDEX email_pending ON email_deliveries(next_attempt_at) WHERE status IN ('pending','processing');
    `);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE email_deliveries; ALTER TABLE notification_rules DROP COLUMN email');
  }
}

export const database = new DataSource({
  type: 'postgres',
  host: process.env.POSTGRES_HOST ?? '127.0.0.1',
  port: Number(process.env.POSTGRES_PORT ?? 5432),
  database: process.env.POSTGRES_DB ?? 'app',
  username: process.env.POSTGRES_USER ?? 'app',
  password: process.env.POSTGRES_PASSWORD,
  synchronize: false,
  migrations: [InitialSchema1795380000000, EmailNotifications1796150000000],
});
