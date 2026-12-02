// Runs against the production build, including the Nest Swagger compiler plugin.
// Controllers are compiled with stubbed dependencies: no database/network is used.
require('reflect-metadata');
const { Test } = require('@nestjs/testing');
const { SwaggerModule, DocumentBuilder } = require('@nestjs/swagger');
const { strict: assert } = require('node:assert');
const baseline = require('../test/fixtures/openapi-baseline.json');

async function main() {
  const controllers = [
    require('../dist/auth/auth.controller').AuthController,
    require('../dist/pets/pets.controller').PetsController,
    require('../dist/devices/devices.controller').DevicesController,
    require('../dist/notifications/notifications.controller').NotificationsController,
    require('../dist/health/health.controller').HealthController,
  ];
  const dependencies = new Set(
    controllers.flatMap((c) => Reflect.getMetadata('design:paramtypes', c) ?? []),
  );
  const module = await Test.createTestingModule({
    controllers,
    providers: [...dependencies].map((provide) => ({ provide, useValue: {} })),
  }).compile();
  const app = module.createNestApplication();
  try {
    app.setGlobalPrefix('api/v1', { exclude: ['health'] });
    const config = new DocumentBuilder()
      .setTitle('Grupo 8 API')
      .setVersion('1')
      .addBearerAuth()
      .build();
    const { completeOpenApi } = require('../dist/common/openapi');
    const actual = JSON.parse(
      JSON.stringify(completeOpenApi(SwaggerModule.createDocument(app, config))),
    );
    assert.deepStrictEqual(actual, baseline);
    console.log(
      'OpenAPI matches the pre-refactor contract (paths, schemas, responses and extensions).',
    );
  } finally {
    await app.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
