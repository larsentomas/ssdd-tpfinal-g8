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
  const mail = ['MAIL_HOST', 'MAIL_PORT', 'MAIL_USER', 'MAIL_PASSWORD', 'MAIL_FROM'];
  if (mail.some((k) => env[k]) && !mail.every((k) => env[k]))
    throw new Error('Configure all five MAIL variables or leave all empty');
  if (
    env.MAIL_PORT &&
    (!/^\d+$/.test(env.MAIL_PORT) || Number(env.MAIL_PORT) < 1 || Number(env.MAIL_PORT) > 65535)
  )
    throw new Error('MAIL_PORT must be between 1 and 65535');
  return env;
}
