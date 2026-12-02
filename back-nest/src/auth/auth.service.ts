import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { randomUUID } from 'crypto';
import { TransactionExecutor } from '../database/transaction.executor';
import { AuthRepository } from './auth.repository';

import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';

import { fail } from '../common/views';

@Injectable()
export class AuthService {
  constructor(
    private transactions: TransactionExecutor,
    private repository: AuthRepository,
    private jwt: JwtService,
  ) {}
  token(user: any) {
    return { accessToken: this.jwt.sign({ sub: user.id }), tokenType: 'Bearer', expiresIn: 3600 };
  }
  async register(dto: RegisterDto) {
    const id = randomUUID(),
      hash = await argon2.hash(dto.password);
    try {
      await this.transactions.run(async (m) => {
        await this.repository.insertUser(
          [id, dto.email.trim().toLowerCase(), hash, dto.name.trim(), dto.phone ?? null],
          m,
        );
        await this.repository.createSettings([id], m);
      });
    } catch (e: any) {
      if (e.code === '23505') fail(409, 'EMAIL_ALREADY_EXISTS', 'Email already registered.');
      throw e;
    }
    return this.token({ id });
  }
  async login(dto: LoginDto) {
    const [user] = await this.repository.findByEmail([dto.email.trim().toLowerCase()]);
    if (!user || !(await argon2.verify(user.password_hash, dto.password)))
      fail(401, 'INVALID_CREDENTIALS', 'Invalid credentials.');
    return this.token(user);
  }
}
