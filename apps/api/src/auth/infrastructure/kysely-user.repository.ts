import { sql } from 'kysely';
import type { Database, Db } from '../../shared/infrastructure/database.js';
import type { User, UserRepository } from '../application/ports.js';

export class KyselyUserRepository implements UserRepository {
  constructor(private readonly db: Db) {}

  async insert(user: User): Promise<boolean> {
    const row = await this.db
      .insertInto('app.users')
      .values({
        id: user.id,
        email: user.email,
        password_hash: user.passwordHash,
        created_at: user.createdAt,
      })
      .onConflict((conflict) => conflict.expression(sql`lower(email)`).doNothing())
      .returning('id')
      .executeTakeFirst();
    return row !== undefined;
  }

  async findByEmail(email: string): Promise<User | null> {
    const row = await this.db
      .selectFrom('app.users')
      .selectAll()
      .where(sql<boolean>`lower(email) = lower(${email})`)
      .executeTakeFirst();
    return row ? toUser(row) : null;
  }

  async findById(id: string): Promise<User | null> {
    const row = await this.db
      .selectFrom('app.users')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    return row ? toUser(row) : null;
  }
}

const toUser = (row: Database['app.users']): User => ({
  id: row.id,
  email: row.email,
  passwordHash: row.password_hash,
  createdAt: row.created_at,
});
