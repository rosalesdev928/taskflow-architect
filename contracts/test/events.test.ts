import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { describe, expect, it } from 'vitest';
import schema from '../events.v1.schema.json' with { type: 'json' };
import examples from '../examples.v1.json' with { type: 'json' };

const ajv = new Ajv2020({ allErrors: true, strict: true, strictTypes: false });
addFormats(ajv);
const isValid = ajv.compile(schema);

// The worker checks its own models against the same examples.
describe('events v1 contract', () => {
  it.each(examples.valid)('accepts $name', ({ event }) => {
    expect(isValid(event), JSON.stringify(isValid.errors)).toBe(true);
  });

  it.each(examples.invalid)('rejects $name', ({ event }) => {
    expect(isValid(event)).toBe(false);
  });
});
