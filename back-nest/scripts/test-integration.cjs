const { spawnSync } = require('node:child_process');
const result = spawnSync(
  process.execPath,
  [require.resolve('jest/bin/jest'), '--runInBand', '--testPathPattern=integration'],
  {
    stdio: 'inherit',
    env: { ...process.env, RUN_INTEGRATION: '1' },
  },
);
process.exit(result.status ?? 1);
