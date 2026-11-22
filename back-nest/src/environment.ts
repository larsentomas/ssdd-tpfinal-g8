export function validateEnvironment(env: Record<string, any>) {
  for (const key of ['POSTGRES_PASSWORD', 'JWT_SECRET'])
    if (!env[key]) throw new Error(`${key} is required`);
  if (env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters');
  if (!['mock', 'real', undefined].includes(env.OVENBIRD_MODE))
    throw new Error('OVENBIRD_MODE must be real or mock');
  if (env.NODE_ENV === 'production' && env.OVENBIRD_MODE === 'mock')
    throw new Error('Mock Ovenbird is forbidden in production');
  if (env.OVENBIRD_MODE !== 'mock')
    for (const key of ['OVENBIRD_URL', 'OVENBIRD_CLIENT_ID', 'OVENBIRD_CLIENT_SECRET'])
      if (!env[key]) throw new Error(`${key} is required in real mode`);
  const vapid = ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'];
  if (vapid.some((k) => env[k]) && !vapid.every((k) => env[k]))
    throw new Error('Configure all three VAPID variables or leave all empty');
  return env;
}
