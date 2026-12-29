import { type Selectable, sql } from 'kysely';
import {
  type Database,
  type Db,
  lockForUser,
  rejectRemovedAccount,
} from '../../shared/infrastructure/database.js';
import type { ProjectRepository } from '../application/projects.js';
import type { Project } from '../domain/project.js';

export class KyselyProjectRepository implements ProjectRepository {
  constructor(private readonly db: Db) {}

  insert({ id, userId, name, color, createdAt }: Project, limit: number): Promise<boolean> {
    return this.db.transaction().execute(async (tx) => {
      // Two requests at once would count the same projects and both would fit.
      await lockForUser(tx, userId);
      const result = await sql`
        INSERT INTO app.projects (id, user_id, name, color, created_at)
        SELECT ${id}::uuid, ${userId}::uuid, ${name}, ${color}, ${createdAt}::timestamptz
        WHERE (SELECT count(*) FROM app.projects WHERE user_id = ${userId}::uuid) < ${limit}
      `
        .execute(tx)
        .catch(rejectRemovedAccount);
      return result.numAffectedRows === 1n;
    });
  }

  async find(userId: string, id: string): Promise<Project | null> {
    const row = await this.db
      .selectFrom('app.projects')
      .selectAll()
      .where('id', '=', id)
      .where('user_id', '=', userId)
      .executeTakeFirst();
    return row ? toProject(row) : null;
  }

  async list(userId: string): Promise<Project[]> {
    const rows = await this.db
      .selectFrom('app.projects')
      .selectAll()
      .where('user_id', '=', userId)
      .orderBy(sql`lower(name)`)
      .orderBy('id')
      .execute();
    return rows.map(toProject);
  }

  async update({ id, userId, name, color }: Project): Promise<boolean> {
    const result = await this.db
      .updateTable('app.projects')
      .set({ name, color })
      .where('id', '=', id)
      .where('user_id', '=', userId)
      .executeTakeFirst();
    return result.numUpdatedRows === 1n;
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const result = await this.db
      .deleteFrom('app.projects')
      .where('id', '=', id)
      .where('user_id', '=', userId)
      .executeTakeFirst();
    return result.numDeletedRows === 1n;
  }
}

const toProject = (row: Selectable<Database['app.projects']>): Project => ({
  id: row.id,
  userId: row.user_id,
  name: row.name,
  color: row.color,
  createdAt: row.created_at,
});
