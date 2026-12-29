import { Matches, ValidateIf } from 'class-validator';

/** Unlike @IsOptional(), an explicit null is still rejected. */
export const IfPresent = () => ValidateIf((_object, value) => value !== undefined);

/** PostgreSQL cannot store NUL characters, nor half of an emoji left by a careless cut. */
export const Storable = (options: { each?: boolean } = {}) =>
  Matches(/^[^\0\p{Surrogate}]*$/u, {
    ...options,
    message: '$property contains invalid characters',
  });
