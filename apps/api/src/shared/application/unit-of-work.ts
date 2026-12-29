/** Runs work whose writes are all stored, or none of them if it throws. */
export interface UnitOfWork<Stores> {
  run<T>(work: (stores: Stores) => Promise<T>): Promise<T>;
}
