import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { AppError } from '../../shared/domain/app-error.js';
import { UserId } from '../../shared/http/decorators.js';
import { CreateTask } from '../application/create-task.js';
import { DeleteTask } from '../application/delete-task.js';
import { GetActivity } from '../application/get-activity.js';
import { GetTask } from '../application/get-task.js';
import { ListTasks } from '../application/list-tasks.js';
import { SummarizeTasks } from '../application/summarize-tasks.js';
import { ChangeTaskStatus, EditTask, PlaceTask } from '../application/update-task.js';
import { decodeCursor, encodeCursor } from './cursor.js';
import {
  ActivityListResponse,
  ActivityResponse,
  ChangeStatusDto,
  CreateTaskDto,
  EditTaskDto,
  ListTasksDto,
  PlaceTaskDto,
  SummaryQueryDto,
  TaskPageResponse,
  TaskResponse,
  TaskSummaryResponse,
} from './task.dto.js';

@ApiTags('tasks')
@ApiBearerAuth()
@ApiUnauthorizedResponse()
@ApiBadRequestResponse()
@Controller('tasks')
export class TasksController {
  constructor(
    @Inject(CreateTask) private readonly createTask: CreateTask,
    @Inject(ListTasks) private readonly listTasks: ListTasks,
    @Inject(GetTask) private readonly getTask: GetTask,
    @Inject(SummarizeTasks) private readonly summarizeTasks: SummarizeTasks,
    @Inject(EditTask) private readonly editTask: EditTask,
    @Inject(ChangeTaskStatus) private readonly changeTaskStatus: ChangeTaskStatus,
    @Inject(PlaceTask) private readonly placeTask: PlaceTask,
    @Inject(GetActivity) private readonly getActivity: GetActivity,
    @Inject(DeleteTask) private readonly deleteTask: DeleteTask,
  ) {}

  @Post()
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    schema: { type: 'string', maxLength: 128 },
  })
  @ApiCreatedResponse({ type: TaskResponse })
  @ApiOkResponse({ type: TaskResponse, description: 'Repeated request; original task' })
  @ApiUnprocessableEntityResponse({ description: 'The key was used for a different task' })
  async create(
    @UserId() userId: string,
    @Body() body: CreateTaskDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<TaskResponse> {
    if (idempotencyKey && idempotencyKey.length > 128) {
      throw new AppError('invalid', 'Idempotency-Key is limited to 128 characters');
    }
    const { task, created } = await this.createTask.execute({
      userId,
      ...body,
      idempotencyKey: idempotencyKey || undefined,
    });
    reply.status(created ? 201 : 200);
    return TaskResponse.from(task);
  }

  @Get()
  @ApiOkResponse({ type: TaskPageResponse })
  async list(@UserId() userId: string, @Query() query: ListTasksDto): Promise<TaskPageResponse> {
    const page = await this.listTasks.execute({
      userId,
      status: query.status,
      projectId: query.projectId,
      priority: query.priority,
      search: query.search?.trim(),
      limit: query.limit,
      after: query.cursor ? decodeCursor(query.cursor) : undefined,
    });
    return {
      items: page.items.map(TaskResponse.from),
      nextCursor: page.next && encodeCursor(page.next),
    };
  }

  @Get('summary')
  @ApiOkResponse({ type: TaskSummaryResponse })
  summary(@UserId() userId: string, @Query() query: SummaryQueryDto): Promise<TaskSummaryResponse> {
    return this.summarizeTasks.execute({ userId, ...query });
  }

  @Get(':id')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: TaskResponse })
  @ApiNotFoundResponse()
  async get(
    @UserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<TaskResponse> {
    return TaskResponse.from(await this.getTask.execute(userId, id));
  }

  @Patch(':id')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: TaskResponse })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'Stale version' })
  async edit(
    @UserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...changes }: EditTaskDto,
  ): Promise<TaskResponse> {
    return TaskResponse.from(await this.editTask.execute({ userId, id, version }, changes));
  }

  @Patch(':id/status')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: TaskResponse })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'Stale version, or the task already has that status' })
  async changeStatus(
    @UserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, status }: ChangeStatusDto,
  ): Promise<TaskResponse> {
    return TaskResponse.from(await this.changeTaskStatus.execute({ userId, id, version }, status));
  }

  @Patch(':id/place')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: TaskResponse })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'Stale version, or the task above left the column' })
  async place(
    @UserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...place }: PlaceTaskDto,
  ): Promise<TaskResponse> {
    return TaskResponse.from(await this.placeTask.execute({ userId, id, version }, place));
  }

  @Get(':id/activity')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: ActivityListResponse })
  @ApiNotFoundResponse()
  async activity(
    @UserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ActivityListResponse> {
    return { items: (await this.getActivity.execute(userId, id)).map(ActivityResponse.from) };
  }

  @Delete(':id')
  @ApiParam({ name: 'id', format: 'uuid' })
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiNotFoundResponse()
  delete(@UserId() userId: string, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.deleteTask.execute(userId, id);
  }
}
