import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';
export class RuleDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsBoolean() push?: boolean;
  @IsOptional() @IsBoolean() email?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(95) threshold?: number;
  @IsOptional() @IsInt() @Min(0) @Max(600) delaySeconds?: number;
  @IsOptional() @IsInt() @Min(0) @Max(86400) cooldownSeconds?: number;
}
