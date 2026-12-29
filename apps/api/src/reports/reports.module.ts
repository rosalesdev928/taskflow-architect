import { Module } from '@nestjs/common';
import { KyselyEventOutbox } from '../outbox/infrastructure/kysely-event-outbox.js';
import { DB, type Db } from '../shared/infrastructure/database.js';
import { KyselyUnitOfWork } from '../shared/infrastructure/kysely-unit-of-work.js';
import { GetReport } from './application/get-report.js';
import { RequestReport } from './application/request-report.js';
import { ReportsController } from './http/reports.controller.js';
import { KyselyReportRepository } from './infrastructure/kysely-report.repository.js';

@Module({
  controllers: [ReportsController],
  providers: [
    {
      provide: RequestReport,
      inject: [DB],
      useFactory: (db: Db) =>
        new RequestReport(
          new KyselyUnitOfWork(db, (tx) => ({
            reports: new KyselyReportRepository(tx),
            events: new KyselyEventOutbox(tx),
          })),
          () => new Date(),
        ),
    },
    {
      provide: GetReport,
      inject: [DB],
      useFactory: (db: Db) => new GetReport(new KyselyReportRepository(db)),
    },
  ],
})
export class ReportsModule {}
