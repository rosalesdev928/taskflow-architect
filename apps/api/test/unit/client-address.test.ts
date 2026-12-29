import { expect, it } from 'vitest';
import { clientAddress } from '../../src/shared/http/rate-limit.guard.js';

it.each([
  ['203.0.113.7', '203.0.113.7'],
  ['::ffff:203.0.113.7', '203.0.113.7'],
  ['2001:db8::1', '2001:db8:0:0::/64'],
  ['2001:0db8:0:0:ffff::2', '2001:db8:0:0::/64'],
  ['2001:db8:0:1::1', '2001:db8:0:1::/64'],
  ['::1', '0:0:0:0::/64'],
])('groups %s as %s', (ip, expected) => {
  expect(clientAddress(ip)).toBe(expected);
});
