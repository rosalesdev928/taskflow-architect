import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { IfPresent, Storable } from '../../shared/http/validation.js';
import { PROJECT_COLORS, type Project, type ProjectColor } from '../domain/project.js';

export class CreateProjectDto {
  @ApiProperty({ minLength: 1, maxLength: 60 })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  @Storable()
  name!: string;

  @ApiPropertyOptional({ enum: PROJECT_COLORS, default: 'blue' })
  @IfPresent()
  @IsIn(PROJECT_COLORS)
  color?: ProjectColor;
}

export class EditProjectDto {
  @ApiPropertyOptional({ minLength: 1, maxLength: 60 })
  @IfPresent()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  @Storable()
  name?: string;

  @ApiPropertyOptional({ enum: PROJECT_COLORS })
  @IfPresent()
  @IsIn(PROJECT_COLORS)
  color?: ProjectColor;
}

export class ProjectResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: PROJECT_COLORS })
  color!: ProjectColor;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  static from({ id, name, color, createdAt }: Project): ProjectResponse {
    return { id, name, color, createdAt: createdAt.toISOString() };
  }
}

export class ProjectListResponse {
  @ApiProperty({ type: [ProjectResponse] })
  items!: ProjectResponse[];
}
