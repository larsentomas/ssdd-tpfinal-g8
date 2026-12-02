import { Type } from 'class-transformer';
import { IsOptional, IsString, ValidateNested } from 'class-validator';
import { QuietDto } from './quiet.dto';

export class SettingsDto {
  @IsOptional() @IsString() timezone?: string;
  @IsOptional() @ValidateNested() @Type(() => QuietDto) quiet?: QuietDto;
}
