import type { FastifyServerOptions } from 'fastify';
import type { ServerConfig } from '../config';

/** Pino logger options: pretty output in development, JSON lines in production. */
export function loggerOptions(config: ServerConfig): FastifyServerOptions['logger'] {
  if (config.NODE_ENV === 'production') {
    return { level: config.LOG_LEVEL };
  }
  return {
    level: config.LOG_LEVEL,
    transport: {
      target: 'pino-pretty',
      options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname', singleLine: true },
    },
  };
}
