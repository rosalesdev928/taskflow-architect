import { type DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AuthModule } from './auth/auth.module.js';
import type { AppConfig } from './config.js';
import { ProjectsModule } from './projects/projects.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { CoreModule } from './shared/core.module.js';
import { AuthGuard } from './shared/http/auth.guard.js';
import { ProblemFilter } from './shared/http/problem.filter.js';
import { RateLimitGuard } from './shared/http/rate-limit.guard.js';
import { TasksModule } from './tasks/tasks.module.js';

@Module({})
class AppModule {}

export function appModule(config: AppConfig): DynamicModule {
  return {
    module: AppModule,
    imports: [CoreModule.forRoot(config), AuthModule, TasksModule, ProjectsModule, ReportsModule],
    providers: [
      { provide: APP_FILTER, useClass: ProblemFilter },
      // Order matters: authenticate first, then count per user.
      { provide: APP_GUARD, useClass: AuthGuard },
      { provide: APP_GUARD, useClass: RateLimitGuard },
    ],
  };
}
