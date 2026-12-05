import { env } from './env.js';

export function getAllowedCorsOrigins(): string[] {
  return [
    ...env.CORS_ORIGIN.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    ...(env.NODE_ENV === 'development' ? ['http://localhost:8080'] : []),
  ];
}
