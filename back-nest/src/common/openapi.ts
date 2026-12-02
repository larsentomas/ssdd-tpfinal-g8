import { OpenAPIObject } from '@nestjs/swagger';
// Explicit public response schemas keep database field names out of the API contract.
export function completeOpenApi(doc: OpenAPIObject) {
  const string = { type: 'string' },
    nullableString = { type: 'string', nullable: true },
    date = { type: 'string', format: 'date-time' };
  const object = (properties: any, required = Object.keys(properties)) => ({
    type: 'object',
    properties,
    required,
  });
  const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
  const page = (name: string) =>
    object({
      data: { type: 'array', items: ref(name) },
      meta: object({
        page: { type: 'integer' },
        limit: { type: 'integer' },
        total: { type: 'integer' },
      }),
    });
  doc.components ??= {};
  doc.components.schemas = {
    ...doc.components.schemas,
    ...({
      AuthToken: object({
        accessToken: string,
        tokenType: { type: 'string', enum: ['Bearer'] },
        expiresIn: { type: 'integer', example: 3600 },
      }),
      User: object({ id: string, email: string, name: string, phone: nullableString }, [
        'id',
        'email',
        'name',
      ]),
      Pet: object({
        id: string,
        name: string,
        species: { type: 'string', enum: ['dog', 'cat', 'other'] },
        breed: nullableString,
        birthDate: nullableString,
        photoUrl: nullableString,
        deviceId: nullableString,
        createdAt: date,
        updatedAt: date,
      }),
      Device: object({
        deviceId: string,
        name: string,
        productId: { type: 'string', example: 'ob.lora.unit' },
        online: { type: 'boolean' },
        lastSeenAt: { ...date, nullable: true },
        petId: nullableString,
      }),
      Problem: object(
        {
          type: string,
          title: string,
          status: { type: 'integer' },
          detail: string,
          code: string,
          errors: { type: 'array', items: object({ field: string, message: string }) },
        },
        ['type', 'title', 'status', 'detail', 'code'],
      ),
      Notification: object({
        id: string,
        petId: nullableString,
        petName: string,
        deviceId: string,
        type: { type: 'string', enum: ['low_battery', 'offline', 'back_online'] },
        message: string,
        context: { type: 'object' },
        createdAt: date,
        readAt: { ...date, nullable: true },
      }),
    } as any),
  };
  const responses: Record<string, any> = {
    'post /auth/register': ref('AuthToken'),
    'post /auth/login': ref('AuthToken'),
    'get /auth/me': ref('User'),
    'get /pets': page('Pet'),
    'post /pets': ref('Pet'),
    'get /pets/{petId}': ref('Pet'),
    'patch /pets/{petId}': ref('Pet'),
    'get /devices': page('Device'),
    'put /pets/{petId}/device': ref('Pet'),
    'post /pairing-codes': object({ code: string, expiresAt: date }),
    'post /embed-token': object({ token: string, expiresAt: date }),
    'get /capabilities': object({
      apiVersion: { type: 'string', enum: ['1'] },
      variants: { type: 'array', items: { type: 'string', enum: ['notifications'] } },
    }),
    'get /notifications': page('Notification'),
  };
  for (const [path, item] of Object.entries(doc.paths))
    for (const [method, operation] of Object.entries(item ?? {})) {
      if (!['get', 'post', 'patch', 'put', 'delete'].includes(method)) continue;
      const op = operation as any,
        relative = path.replace('/api/v1', ''),
        key = `${method} ${relative}`;
      const publicRoute =
        ['post /auth/register', 'post /auth/login', 'get /capabilities'].includes(key) ||
        path === '/health';
      if (!publicRoute) op.security = [{ bearer: [] }];
      // Keep the existing settings response contract. The compiler now infers an
      // anonymous object from typed repositories, which is not a public schema.
      if (relative === '/notification-settings' && ['get', 'patch'].includes(method))
        op.responses['200'] = { description: '' };
      if (responses[key]) {
        const status =
          method === 'post' && !['/auth/login', '/embed-token'].includes(relative) ? '201' : '200';
        op.responses[status] = {
          description: 'Success',
          content: { 'application/json': { schema: responses[key] } },
        };
      }
      for (const status of ['400', '401', '403', '404', '409', '422', '429', '502', '503'])
        op.responses[status] ??= {
          description: 'Problem response',
          content: { 'application/problem+json': { schema: ref('Problem') } },
        };
      if (
        relative.includes('notification') ||
        relative.startsWith('/push/') ||
        relative === '/integration-health'
      )
        op['x-variant'] = 'notifications';
    }
  return doc;
}
