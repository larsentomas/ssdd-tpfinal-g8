import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { completeOpenApi } from './common/openapi';
import { ProblemFilter } from './common/problem.filter';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  app.setGlobalPrefix('api/v1', { exclude: ['health'] });
  app.enableCors();
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: false, transform: true }),
  );
  app.useGlobalFilters(new ProblemFilter());
  const config = new DocumentBuilder()
    .setTitle('Grupo 8 API')
    .setVersion('1')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('api/docs', app, completeOpenApi(SwaggerModule.createDocument(app, config)), {
    jsonDocumentUrl: '/api/docs-json',
  });
  await app.listen(process.env.PORT ?? 3001);
}

void bootstrap();
