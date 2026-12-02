import { IsString, Length, Matches } from 'class-validator';
export class PushKeysDto {
  @IsString() @Length(80, 100) @Matches(/^[A-Za-z0-9_-]+$/) p256dh!: string;
  @IsString() @Length(20, 30) @Matches(/^[A-Za-z0-9_-]+$/) auth!: string;
}
