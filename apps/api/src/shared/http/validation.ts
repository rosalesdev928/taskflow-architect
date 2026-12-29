import { Matches, ValidateIf } from 'class-validator';

/** Unlike @IsOptional(), an explicit null is still rejected. */
export const IfPresent = () => ValidateIf((_object, value) => value !== undefined);

/** PostgreSQL text cannot hold NUL characters. */
export const NoNul = (options: { each?: boolean } = {}) =>
  Matches(/^[^\0]*$/, { ...options, message: '$property contains invalid characters' });
