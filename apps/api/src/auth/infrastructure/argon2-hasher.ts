import { hash, verify } from '@node-rs/argon2';
import type { PasswordHasher } from '../application/ports.js';

// argon2id with the minimum cost OWASP recommends.
const OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };

export class Argon2Hasher implements PasswordHasher {
  hash(password: string): Promise<string> {
    return hash(password, OPTIONS);
  }

  verify(passwordHash: string, password: string): Promise<boolean> {
    return verify(passwordHash, password);
  }
}
