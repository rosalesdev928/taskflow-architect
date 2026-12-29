import { AppError } from '../../shared/domain/app-error.js';
import type { UserRepository } from './ports.js';

export class GetUser {
  constructor(private readonly users: UserRepository) {}

  async execute(id: string): Promise<{ id: string; email: string }> {
    const user = await this.users.findById(id);
    // The token outlives an account that was removed.
    if (!user) throw new AppError('unauthorized', 'The account no longer exists');
    return { id: user.id, email: user.email };
  }
}
