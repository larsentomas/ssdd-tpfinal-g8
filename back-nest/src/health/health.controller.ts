import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/public.decorator';
import { HealthService } from './health.service';
@Controller('health')
export class HealthController {
  constructor(private readonly service: HealthService) {}
  @Get() @Public() check() {
    return this.service.check();
  }
}
