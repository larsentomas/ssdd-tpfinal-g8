import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TransactionContext } from '../database/transaction.executor';
import { NotificationSettings } from '../notifications/entities/notification-settings.entity';
import { User } from './entities/user.entity';
@Injectable()
export class AuthRepository {
  constructor(@InjectRepository(User) private readonly repository: Repository<User>) {}
  async insertUser(
    [id, email, passwordHash, name, phone]: [
      id: string,
      email: string,
      passwordHash: string,
      name: string,
      phone: string | null,
    ],
    context?: TransactionContext,
  ) {
    const parameters = { id, email, passwordHash, name, phone };
    return (
      await (context ?? this.repository.manager)
        .getRepository(User)
        .createQueryBuilder()
        .insert()
        .values({
          id: parameters.id,
          email: parameters.email,
          password_hash: parameters.passwordHash,
          name: parameters.name,
          phone: parameters.phone,
        })
        .execute()
    ).raw as User[];
  }
  async createSettings([userId]: [userId: string], context?: TransactionContext) {
    const parameters = { userId };
    return (
      await (context ?? this.repository.manager)
        .getRepository(NotificationSettings)
        .createQueryBuilder()
        .insert()
        .values({ user_id: parameters.userId })
        .execute()
    ).raw as NotificationSettings[];
  }
  async findByEmail([email]: [email: string], context?: TransactionContext) {
    const parameters = { email };
    return (context ?? this.repository.manager)
      .getRepository(User)
      .createQueryBuilder('users')
      .select('*')
      .where('email=:email', parameters)
      .getRawMany<User>();
  }
  async findIdentity([id]: [id: string], context?: TransactionContext) {
    const parameters = { id };
    return (context ?? this.repository.manager)
      .getRepository(User)
      .createQueryBuilder('users')
      .select('id,email,name,phone')
      .where('id=:id', parameters)
      .getRawMany<Pick<User, 'id' | 'email' | 'name' | 'phone'>>();
  }
}
