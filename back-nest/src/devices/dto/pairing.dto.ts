import { IsOptional, IsString, MaxLength } from 'class-validator';
export class PairingDto {
  @IsOptional() @IsString() @MaxLength(120) label?: string;
}
