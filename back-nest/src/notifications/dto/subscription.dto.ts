import { Type } from 'class-transformer';
import { IsObject, IsUrl, MaxLength, ValidateNested } from 'class-validator';
import { PushKeysDto } from './push-keys.dto';

export class SubscriptionDto {
  @IsUrl({ protocols: ['https'], require_protocol: true }) @MaxLength(2048) endpoint!: string;
  @IsObject() @ValidateNested() @Type(() => PushKeysDto) keys!: PushKeysDto;
}
