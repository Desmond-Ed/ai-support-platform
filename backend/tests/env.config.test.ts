import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/config/env.js';

const base = {
  DATABASE_URL: 'postgresql://example/db',
  JWT_ACCESS_SECRET: 'access',
  JWT_REFRESH_SECRET: 'refresh',
  REDIS_URL: 'redis://localhost:6379',
};

describe('parseEnv TRUST_PROXY (F-01)', () => {
  it('rejects production when TRUST_PROXY is not set explicitly', () => {
    const result = parseEnv({ ...base, NODE_ENV: 'production' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.flatten().fieldErrors.TRUST_PROXY?.[0]).toMatch(/required/i);
    }
  });

  it('accepts an explicit TRUST_PROXY in production, including a deliberate 0', () => {
    const one = parseEnv({ ...base, NODE_ENV: 'production', TRUST_PROXY: '1' });
    const zero = parseEnv({ ...base, NODE_ENV: 'production', TRUST_PROXY: '0' });
    expect(one.success && one.data.TRUST_PROXY).toBe(1);
    expect(zero.success && zero.data.TRUST_PROXY).toBe(0);
  });

  it('defaults TRUST_PROXY to 0 outside production', () => {
    const result = parseEnv({ ...base, NODE_ENV: 'development' });
    expect(result.success && result.data.TRUST_PROXY).toBe(0);
  });

  it('treats an empty or whitespace-only TRUST_PROXY as unset in production', () => {
    const empty = parseEnv({ ...base, NODE_ENV: 'production', TRUST_PROXY: '' });
    const whitespace = parseEnv({ ...base, NODE_ENV: 'production', TRUST_PROXY: '   ' });
    expect(empty.success).toBe(false);
    expect(whitespace.success).toBe(false);
  });
});
