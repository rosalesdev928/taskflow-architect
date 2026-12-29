import type { UnitOfWork } from '../application/unit-of-work.js';
import type { Db } from './database.js';

export class KyselyUnitOfWork<Stores> implements UnitOfWork<Stores> {
  constructor(
    private readonly db: Db,
    private readonly createStores: (tx: Db) => Stores,
  ) {}

  run<T>(work: (stores: Stores) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((tx) => work(this.createStores(tx)));
  }
}
