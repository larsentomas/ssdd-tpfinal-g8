import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { PageDto } from '../../common/dto/page.dto';

export class FeedDto extends PageDto {
  @IsOptional() @IsUUID() petId?: string;
  @IsOptional() @IsIn(['low_battery', 'offline', 'back_online']) type?: string;
  @IsOptional() @IsIn(['true', 'false']) unread?: string;
}
