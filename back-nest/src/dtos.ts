import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsUUID,
} from 'class-validator';
export class LoginDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @MaxLength(1024) password!: string;
}
export class RegisterDto extends LoginDto {
  @MinLength(8) declare password: string;
  @IsString() @Length(1, 120) name!: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
}
export class PageDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}
export class PetCreateDto {
  @IsString() @Length(1, 120) name!: string;
  @IsIn(['dog', 'cat', 'other']) species!: string;
  @IsOptional() @IsString() @MaxLength(120) breed?: string | null;
  @IsOptional() @IsISO8601() birthDate?: string | null;
  @IsOptional() @IsUrl({ protocols: ['http', 'https'], require_protocol: true }) photoUrl?:
    string | null;
}
export class PetUpdateDto {
  @IsOptional() @IsString() @Length(1, 120) name?: string;
  @IsOptional() @IsIn(['dog', 'cat', 'other']) species?: string;
  @IsOptional() @IsString() @MaxLength(120) breed?: string | null;
  @IsOptional() @IsISO8601() birthDate?: string | null;
  @IsOptional() @IsUrl({ protocols: ['http', 'https'], require_protocol: true }) photoUrl?:
    string | null;
}
export class PairingDto {
  @IsOptional() @IsString() @MaxLength(120) label?: string;
}
export class LinkDto {
  @IsString() @Length(1, 200) deviceId!: string;
}
export class EmbedDto {
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsString({ each: true })
  deviceIds?: string[];
  @IsOptional() @IsUUID() petId?: string;
  @IsOptional() @IsInt() @Min(1) @Max(3600) ttlS = 900;
}
export class QuietDto {
  @IsBoolean() enabled!: boolean;
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) start!: string;
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) end!: string;
}
export class SettingsDto {
  @IsOptional() @IsString() timezone?: string;
  @IsOptional() @ValidateNested() @Type(() => QuietDto) quiet?: QuietDto;
}
export class RuleDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsBoolean() push?: boolean;
  @IsOptional() @IsBoolean() email?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(95) threshold?: number;
  @IsOptional() @IsInt() @Min(0) @Max(600) delaySeconds?: number;
  @IsOptional() @IsInt() @Min(0) @Max(86400) cooldownSeconds?: number;
}
export class FeedDto extends PageDto {
  @IsOptional() @IsUUID() petId?: string;
  @IsOptional() @IsIn(['low_battery', 'offline', 'back_online']) type?: string;
  @IsOptional() @IsIn(['true', 'false']) unread?: string;
}
export class PushKeysDto {
  @IsString() @Length(80, 100) @Matches(/^[A-Za-z0-9_-]+$/) p256dh!: string;
  @IsString() @Length(20, 30) @Matches(/^[A-Za-z0-9_-]+$/) auth!: string;
}
export class SubscriptionDto {
  @IsUrl({ protocols: ['https'], require_protocol: true }) @MaxLength(2048) endpoint!: string;
  @IsObject() @ValidateNested() @Type(() => PushKeysDto) keys!: PushKeysDto;
}
