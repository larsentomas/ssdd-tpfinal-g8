import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { AuthService } from './auth.service';
import { Public } from './public.decorator';

import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';

import { userView } from '../common/views';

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
