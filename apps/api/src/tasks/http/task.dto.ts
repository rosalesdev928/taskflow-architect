import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsString,
  IsTimeZone,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import type { TaskSummary } from '../application/ports.js';
import {
  MAX_LABELS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type Task,
  type TaskPriority,
  type TaskStatus,
} from '../domain/task.js';

// Unlike @IsOptional(), an explicit null is still rejected.
const IfPresent = () => ValidateIf((_object, value) => value !== undefined);

// PostgreSQL text cannot hold NUL characters.
const NO_NUL = /^[^\0]*$/;
const NoNul = () => Matches(NO_NUL, { message: '$property contains invalid characters' });

// PostgreSQL has no year zero.
const DAY = /^(?!0000)\d{4}-\d{2}-\d{2}$/;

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

  @ApiPropertyOptional({ enum: TASK_PRIORITIES, default: 'medium' })
  @IfPresent()
  @IsIn(TASK_PRIORITIES)
  priority?: TaskPriority;

  @ApiPropertyOptional({ type: String, format: 'date', nullable: true })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Matches(DAY, { message: '$property must be a day like 2026-01-31' })
  @IsISO8601({ strict: true })
  dueDate?: string | null;

  @ApiPropertyOptional({
    type: 'array',
    maxItems: MAX_LABELS,
    items: { type: 'string', minLength: 1, maxLength: 30 },
  })
  @IfPresent()
  @IsArray()
  @ArrayMaxSize(MAX_LABELS)
  @IsString({ each: true })
  @Length(1, 30, { each: true })
  @Matches(NO_NUL, { each: true, message: '$property contains invalid characters' })
  labels?: string[];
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

  @ApiPropertyOptional({ enum: TASK_PRIORITIES })
  @IfPresent()
  @IsIn(TASK_PRIORITIES)
  priority?: TaskPriority;

  @ApiPropertyOptional({ type: String, format: 'date', nullable: true })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Matches(DAY, { message: '$property must be a day like 2026-01-31' })
  @IsISO8601({ strict: true })
  dueDate?: string | null;

  @ApiPropertyOptional({
    type: 'array',
    maxItems: MAX_LABELS,
    items: { type: 'string', minLength: 1, maxLength: 30 },
  })
  @IfPresent()
  @IsArray()
  @ArrayMaxSize(MAX_LABELS)
  @IsString({ each: true })
  @Length(1, 30, { each: true })
  @Matches(NO_NUL, { each: true, message: '$property contains invalid characters' })
  labels?: string[];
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

  @ApiPropertyOptional({ enum: TASK_PRIORITIES })
  @IfPresent()
  @IsIn(TASK_PRIORITIES)
  priority?: TaskPriority;

  @ApiPropertyOptional({
    maxLength: 100,
    description: 'Text to find in the title, the description or a label',
  })
  @IfPresent()
  @IsString()
  @MaxLength(100)
  @NoNul()
  search?: string;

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

export class SummaryQueryDto {
  @ApiPropertyOptional({
    type: String,
    default: 'UTC',
    example: 'America/Lima',
    description: 'IANA name; decides when each day starts',
  })
  @IsTimeZone()
  // Names only: PostgreSQL reads the sign of an offset like "+05:00" the other way round.
  @Matches(/^[A-Za-z]/, { message: '$property must be an IANA name' })
  timeZone = 'UTC';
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

  @ApiProperty({ enum: TASK_PRIORITIES })
  priority!: TaskPriority;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  dueDate!: string | null;

  @ApiProperty({ type: [String] })
  labels!: string[];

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
      priority: task.priority,
      dueDate: task.dueDate,
      labels: [...task.labels],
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

class StatusCounts implements Record<TaskStatus, number> {
  @ApiProperty({ type: 'integer' })
  pending!: number;

  @ApiProperty({ type: 'integer' })
  in_progress!: number;

  @ApiProperty({ type: 'integer' })
  completed!: number;
}

class DayCount {
  @ApiProperty({ format: 'date' })
  date!: string;

  @ApiProperty({ type: 'integer' })
  count!: number;
}

export class TaskSummaryResponse implements TaskSummary {
  @ApiProperty({ type: StatusCounts })
  byStatus!: StatusCounts;

  @ApiProperty({ type: 'integer', description: 'Not completed and due before today' })
  overdue!: number;

  @ApiProperty({ type: [DayCount], description: 'The last 14 days, oldest first' })
  completedByDay!: DayCount[];
}
