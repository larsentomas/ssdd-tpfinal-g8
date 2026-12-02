import { IsString, Length } from 'class-validator';
export class LinkDto {
  @IsString() @Length(1, 200) deviceId!: string;
}
