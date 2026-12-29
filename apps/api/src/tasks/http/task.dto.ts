import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsString,
  IsTimeZone,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { IfPresent, NoNul } from '../../shared/http/validation.js';
import type { TaskSummary } from '../application/ports.js';
import { type Activity, TRACKED_FIELDS, type TrackedField } from '../domain/activity.js';
import {
  MAX_CHECKLIST_ITEMS,
  MAX_LABELS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type Task,
  type TaskPriority,
  type TaskStatus,
} from '../domain/task.js';

// PostgreSQL has no year zero.
const DAY = /^(?!0000)\d{4}-\d{2}-\d{2}$/;

export class ChecklistItemDto {
  @ApiProperty({ minLength: 1, maxLength: 200 })
  @IsString()
  @Length(1, 200)
  @NoNul()
  text!: string;

  @ApiProperty()
  @IsBoolean()
  done!: boolean;
}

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
  @NoNul({ each: true })
  labels?: string[];

  @ApiPropertyOptional({ type: [ChecklistItemDto], maxItems: MAX_CHECKLIST_ITEMS })
  @IfPresent()
  @IsArray()
  @ArrayMaxSize(MAX_CHECKLIST_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => ChecklistItemDto)
  checklist?: ChecklistItemDto[];

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsUUID()
  projectId?: string | null;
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
  @NoNul({ each: true })
  labels?: string[];

  @ApiPropertyOptional({ type: [ChecklistItemDto], maxItems: MAX_CHECKLIST_ITEMS })
  @IfPresent()
  @IsArray()
  @ArrayMaxSize(MAX_CHECKLIST_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => ChecklistItemDto)
  checklist?: ChecklistItemDto[];

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsUUID()
  projectId?: string | null;
}

export class ChangeStatusDto extends VersionedDto {
  @ApiProperty({ enum: TASK_STATUSES })
  @IsIn(TASK_STATUSES)
  status!: TaskStatus;
}

export class PlaceTaskDto extends ChangeStatusDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'The task of that column that ends right above, or null to go first',
  })
  @ValidateIf((_object, value) => value !== null)
  @IsUUID()
  afterId!: string | null;
}

export class ListTasksDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IfPresent()
  @IsUUID()
  projectId?: string;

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

  @ApiPropertyOptional({ maxLength: 1000, description: 'nextCursor of the previous page' })
  @IfPresent()
  @IsString()
  @MaxLength(1000)
  cursor?: string;
}

export class SummaryQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IfPresent()
  @IsUUID()
  projectId?: string;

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

  @ApiProperty({ type: [ChecklistItemDto] })
  checklist!: ChecklistItemDto[];

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  projectId!: string | null;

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
      checklist: [...task.checklist],
      projectId: task.projectId,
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

export class ActivityResponse {
  @ApiProperty({ enum: ['created', 'edited', 'status_changed'] })
  type!: Activity['type'];

  @ApiProperty({ format: 'date-time' })
  at!: string;

  @ApiPropertyOptional({
    type: 'array',
    items: { type: 'string', enum: [...TRACKED_FIELDS] },
    description: 'Only when it was edited',
  })
  fields?: TrackedField[];

  @ApiPropertyOptional({ enum: TASK_STATUSES, description: 'Only when the status changed' })
  from?: TaskStatus;

  @ApiPropertyOptional({ enum: TASK_STATUSES, description: 'Only when the status changed' })
  to?: TaskStatus;

  static from({ at, ...details }: Activity): ActivityResponse {
    return { ...details, at: at.toISOString() };
  }
}

export class ActivityListResponse {
  @ApiProperty({ type: [ActivityResponse], description: 'The last 50, newest first' })
  items!: ActivityResponse[];
}
