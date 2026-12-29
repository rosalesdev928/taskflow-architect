import type { INestApplication } from '@nestjs/common';
import { ApiProperty, DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';

class ProblemResponse {
  @ApiProperty()
  type!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty({ type: 'integer' })
  status!: number;

  @ApiProperty({ required: false })
  detail?: string;

  @ApiProperty({ type: [String], required: false, description: 'One message per invalid field' })
  errors?: string[];

  @ApiProperty()
  requestId!: string;
}

export function createOpenApi(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('TaskFlow API')
    .setVersion('1.0')
    .addBearerAuth()
    .addCookieAuth('refresh_token')
    .build();
  const document = SwaggerModule.createDocument(app, config, { extraModels: [ProblemResponse] });

  // Every error has the same body, so it is described here and not on each route.
  const content = {
    'application/problem+json': { schema: { $ref: '#/components/schemas/ProblemResponse' } },
  };
  for (const path of Object.values(document.paths)) {
    for (const operation of [path.get, path.post, path.patch, path.delete]) {
      if (!operation) continue;
      operation.responses.default = { description: 'Any other error', content };
      for (const [status, response] of Object.entries(operation.responses)) {
        if (Number(status) >= 400 && response) Object.assign(response, { content });
      }
    }
  }
  return document;
}
