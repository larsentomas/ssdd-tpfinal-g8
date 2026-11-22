import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  HttpCode,
  Injectable,
  Module,
  Post,
  Get,
  Req,
  SetMetadata,
} from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';
import * as argon2 from 'argon2';
import { DatabaseService } from './database.service';
import { LoginDto, RegisterDto } from './dtos';
import { fail, userView } from './common';
export const Public = () => SetMetadata('public', true);
@Injectable()
export class AuthService {
  constructor(
    private db: DatabaseService,
    private jwt: JwtService,
  ) {}
  token(user: any) {
    return { accessToken: this.jwt.sign({ sub: user.id }), tokenType: 'Bearer', expiresIn: 3600 };
  }
  async register(dto: RegisterDto) {
    const id = randomUUID(),
      hash = await argon2.hash(dto.password);
    try {
      await this.db.source.transaction(async (m) => {
        await m.query(
          'INSERT INTO users(id,email,password_hash,name,phone) VALUES($1,$2,$3,$4,$5)',
          [id, dto.email.trim().toLowerCase(), hash, dto.name.trim(), dto.phone ?? null],
        );
        await m.query('INSERT INTO notification_settings(user_id) VALUES($1)', [id]);
      });
    } catch (e: any) {
      if (e.code === '23505') fail(409, 'EMAIL_ALREADY_EXISTS', 'Email already registered.');
      throw e;
    }
    return this.token({ id });
  }
  async login(dto: LoginDto) {
    const [user] = await this.db.query('SELECT * FROM users WHERE email=$1', [
      dto.email.trim().toLowerCase(),
    ]);
    if (!user || !(await argon2.verify(user.password_hash, dto.password)))
      fail(401, 'INVALID_CREDENTIALS', 'Invalid credentials.');
    return this.token(user);
  }
}
@Injectable()
export class AuthGuard implements CanActivate {
  private attempts = new Map<string, { start: number; count: number }>();
  constructor(
    private reflector: Reflector,
    private jwt: JwtService,
    private db: DatabaseService,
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
    const [user] = await this.db.query('SELECT id,email,name,phone FROM users WHERE id=$1', [sub]);
    if (!user) fail(401, 'UNAUTHORIZED', 'Invalid identity.');
    req.user = user;
    return true;
  }
}
@Controller('auth')
export class AuthController {
  constructor(private service: AuthService) {}
  @Public() @Post('register') register(@Body() dto: RegisterDto) {
    return this.service.register(dto);
  }
  @Public() @Post('login') @HttpCode(200) login(@Body() dto: LoginDto) {
    return this.service.login(dto);
  }
  @Get('me') me(@Req() req: any) {
    return userView(req.user);
  }
}
@Module({
  imports: [
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: process.env.JWT_SECRET,
        signOptions: { expiresIn: 3600, algorithm: 'HS256' },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, { provide: APP_GUARD, useClass: AuthGuard }],
})
export class AuthModule {}
