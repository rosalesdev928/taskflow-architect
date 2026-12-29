import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { UserId } from '../../shared/http/decorators.js';
import {
  CreateProject,
  DeleteProject,
  EditProject,
  GetProject,
  ListProjects,
} from '../application/projects.js';
import {
  CreateProjectDto,
  EditProjectDto,
  ProjectListResponse,
  ProjectResponse,
} from './project.dto.js';

@ApiTags('projects')
@ApiBearerAuth()
@ApiUnauthorizedResponse()
@ApiBadRequestResponse()
@Controller('projects')
export class ProjectsController {
  constructor(
    @Inject(CreateProject) private readonly createProject: CreateProject,
    @Inject(ListProjects) private readonly listProjects: ListProjects,
    @Inject(GetProject) private readonly getProject: GetProject,
    @Inject(EditProject) private readonly editProject: EditProject,
    @Inject(DeleteProject) private readonly deleteProject: DeleteProject,
  ) {}

  @Post()
  @ApiCreatedResponse({ type: ProjectResponse })
  @ApiConflictResponse({ description: 'The user has too many projects' })
  async create(@UserId() userId: string, @Body() body: CreateProjectDto): Promise<ProjectResponse> {
    return ProjectResponse.from(await this.createProject.execute({ userId, ...body }));
  }

  @Get()
  @ApiOkResponse({ type: ProjectListResponse })
  async list(@UserId() userId: string): Promise<ProjectListResponse> {
    return { items: (await this.listProjects.execute(userId)).map(ProjectResponse.from) };
  }

  @Get(':id')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: ProjectResponse })
  @ApiNotFoundResponse()
  async get(
    @UserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ProjectResponse> {
    return ProjectResponse.from(await this.getProject.execute(userId, id));
  }

  @Patch(':id')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: ProjectResponse })
  @ApiNotFoundResponse()
  async edit(
    @UserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: EditProjectDto,
  ): Promise<ProjectResponse> {
    return ProjectResponse.from(await this.editProject.execute(userId, id, body));
  }

  @Delete(':id')
  @ApiParam({ name: 'id', format: 'uuid' })
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Its tasks stay, without a project' })
  @ApiNotFoundResponse()
  delete(@UserId() userId: string, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.deleteProject.execute(userId, id);
  }
}
