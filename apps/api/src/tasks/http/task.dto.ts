import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { TASK_STATUSES, type Task, type TaskStatus } from '../domain/task.js';

// Unlike @IsOptional(), an explicit null is still rejected.
const IfPresent = () => ValidateIf((_object, value) => value !== undefined);

// PostgreSQL text cannot hold NUL characters.
const NoNul = () => Matches(/^[^\0]*$/, { message: '$property contains invalid characters' });

export class CreateTaskDto {
  @ApiProperty({ minLength: 1, maxLength: 200 })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @NoNul()
  title!: string;

  @ApiPropertyOptional({ maxLength: 2000 })
  @IfPresent()
  @IsString()
  @MaxLength(2000)
  @NoNul()
  description?: string;
}

class VersionedDto {
  @ApiProperty({
    type: 'integer',
    minimum: 1,
    description: 'The version last read; a stale one gets a 409',
  })
  @IsInt()
  @Min(1)
  version!: number;
}

export class EditTaskDto extends VersionedDto {
  @ApiPropertyOptional({ minLength: 1, maxLength: 200 })
  @IfPresent()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @NoNul()
  title?: string;

  @ApiPropertyOptional({ maxLength: 2000 })
  @IfPresent()
  @IsString()
  @MaxLength(2000)
  @NoNul()
  description?: string;
}

export class ChangeStatusDto extends VersionedDto {
  @ApiProperty({ enum: TASK_STATUSES })
  @IsIn(TASK_STATUSES)
  status!: TaskStatus;
}

export class ListTasksDto {
  @ApiPropertyOptional({ enum: TASK_STATUSES })
  @IfPresent()
  @IsIn(TASK_STATUSES)
  status?: TaskStatus;

  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: 100, default: 20 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;

  @ApiPropertyOptional({ maxLength: 200, description: 'nextCursor of the previous page' })
  @IfPresent()
  @IsString()
  @MaxLength(200)
  cursor?: string;
}

export class TaskResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty({ enum: TASK_STATUSES })
  status!: TaskStatus;

  @ApiProperty({ type: 'integer' })
  version!: number;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  completedAt!: string | null;

  static from(task: Task): TaskResponse {
    return {
      id: task.id,
      title: task.title,
      description: task.description,
      status: task.status,
      version: task.version,
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
      completedAt: task.completedAt?.toISOString() ?? null,
    };
  }
}

export class TaskPageResponse {
  @ApiProperty({ type: [TaskResponse] })
  items!: TaskResponse[];

  @ApiProperty({ type: String, nullable: true })
  nextCursor!: string | null;
}
