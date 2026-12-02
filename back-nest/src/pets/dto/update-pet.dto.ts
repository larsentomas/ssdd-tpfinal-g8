import { IsIn, IsISO8601, IsOptional, IsString, IsUrl, Length, MaxLength } from 'class-validator';
export class PetUpdateDto {
  @IsOptional() @IsString() @Length(1, 120) name?: string;
  @IsOptional() @IsIn(['dog', 'cat', 'other']) species?: string;
  @IsOptional() @IsString() @MaxLength(120) breed?: string | null;
  @IsOptional() @IsISO8601() birthDate?: string | null;
  @IsOptional() @IsUrl({ protocols: ['http', 'https'], require_protocol: true }) photoUrl?:
    string | null;
}
