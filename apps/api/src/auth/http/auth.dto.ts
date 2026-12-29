import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

const NormalizeEmail = () =>
  Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value));

// The two classes repeat fields on purpose: class-validator drops inherited
// rules when a subclass declares the same property again.
export class RegisterDto {
  @ApiProperty({ format: 'email', example: 'ana@example.com', maxLength: 254 })
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  // The upper bound keeps hashing cost under control.
  @ApiProperty({ example: 'correct horse battery', minLength: 10, maxLength: 128 })
  @IsString()
  @MinLength(10)
  @MaxLength(128)
  password!: string;
}

export class LoginDto {
  @ApiProperty({ format: 'email', example: 'ana@example.com', maxLength: 254 })
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ example: 'correct horse battery', maxLength: 128 })
  @IsString()
  @MaxLength(128)
  password!: string;
}

export class UserResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  email!: string;
}

export class SessionResponse {
  @ApiProperty()
  accessToken!: string;

  @ApiProperty({ type: 'integer', description: 'Seconds until the access token expires' })
  expiresIn!: number;
}
