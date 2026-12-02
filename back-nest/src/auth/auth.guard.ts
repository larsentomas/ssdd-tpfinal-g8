import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { AuthRepository } from './auth.repository';

import { fail } from '../common/views';

@Injectable()
export class AuthGuard implements CanActivate {
  private attempts = new Map<string, { start: number; count: number }>();
  constructor(
    private reflector: Reflector,
    private jwt: JwtService,
    private repository: AuthRepository,
  ) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    if (this.reflector.getAllAndOverride('public', [ctx.getHandler(), ctx.getClass()])) {
      if (req.method === 'POST') {
        const now = Date.now();
        for (const [key, value] of this.attempts)
          if (now - value.start > 60000) this.attempts.delete(key);
        const key = req.ip ?? 'unknown',
          bucket = this.attempts.get(key) ?? { start: now, count: 0 };
        bucket.count++;
        this.attempts.set(key, bucket);
        if (bucket.count > 20) fail(429, 'RATE_LIMITED', 'Too many requests. Try again later.');
      }
      return true;
    }
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (!token) fail(401, 'UNAUTHORIZED', 'Bearer token required.');
    let sub: string;
    try {
      sub = this.jwt.verify(token).sub;
    } catch {
      fail(401, 'UNAUTHORIZED', 'Invalid or expired token.');
    }
    if (typeof sub !== 'string' || !/^[0-9a-f-]{36}$/i.test(sub))
      fail(401, 'UNAUTHORIZED', 'Invalid identity.');
    const [user] = await this.repository.findIdentity([sub]);
    if (!user) fail(401, 'UNAUTHORIZED', 'Invalid identity.');
    req.user = user;
    return true;
  }
}
