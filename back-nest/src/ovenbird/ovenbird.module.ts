import { Global, Module } from '@nestjs/common';
import { OvenbirdGateway } from './ovenbird.gateway';
@Global()
@Module({ providers: [OvenbirdGateway], exports: [OvenbirdGateway] })
export class OvenbirdModule {}
