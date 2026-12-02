import { IsBoolean, Matches } from 'class-validator';
export class QuietDto {
  @IsBoolean() enabled!: boolean;
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) start!: string;
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) end!: string;
}
