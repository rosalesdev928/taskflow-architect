import { SignJWT, UnsecuredJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { JwtAccessTokens } from '../../src/auth/infrastructure/jwt-access-tokens.js';

const secret = 'a'.repeat(32);
const tokens = new JwtAccessTokens(secret, 60);
const forge = (key: string, audience = 'taskflow-web') =>
  new SignJWT()
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('user-1')
    .setIssuer('taskflow-api')
    .setAudience(audience)
    .setExpirationTime('1m')
    .sign(new TextEncoder().encode(key));

describe('JwtAccessTokens', () => {
  it('round-trips the user id', async () => {
    const { token, expiresInSeconds } = await tokens.issue('user-1');
    expect(expiresInSeconds).toBe(60);
    expect(await tokens.verify(token)).toBe('user-1');
  });

  it('accepts only its own key, audience, algorithm and lifetime', async () => {
    const unsigned = new UnsecuredJWT()
      .setSubject('user-1')
      .setIssuer('taskflow-api')
      .setAudience('taskflow-web')
      .setExpirationTime('1m')
      .encode();
    const expired = (await new JwtAccessTokens(secret, -1).issue('user-1')).token;
    const candidates = [
      await forge('b'.repeat(32)),
      await forge(secret, 'other-app'),
      unsigned,
      expired,
      'garbage',
    ];
    for (const token of candidates) expect(await tokens.verify(token)).toBeNull();
    expect(await tokens.verify(await forge(secret))).toBe('user-1');
  });
});
