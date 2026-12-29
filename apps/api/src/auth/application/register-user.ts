import { randomUUID } from 'node:crypto';
import type { Clock } from '../../shared/application/clock.js';
import { AppError } from '../../shared/domain/app-error.js';
import type { PasswordHasher, UserRepository } from './ports.js';

export class RegisterUser {
  constructor(
    private readonly users: UserRepository,
    private readonly hasher: PasswordHasher,
    private readonly now: Clock,
  ) {}

  async execute(email: string, password: string): Promise<{ id: string; email: string }> {
    const user = {
      id: randomUUID(),
      email,
      passwordHash: await this.hasher.hash(password),
      createdAt: this.now(),
    };
    if (!(await this.users.insert(user))) {
      throw new AppError('conflict', 'The email is already registered');
    }
    return { id: user.id, email };
  }
}
