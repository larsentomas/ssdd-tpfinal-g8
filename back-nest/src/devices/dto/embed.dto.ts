import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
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
