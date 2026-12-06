import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const logger = vi.hoisted(() => ({ error: vi.fn() }));

vi.mock('../src/utils/logger.js', () => ({ logger }));

import { errorHandler, notFoundHandler } from '../src/middleware/errorHandler.js';
import { AppError } from '../src/utils/AppError.js';

function response(): Response {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response;
}

function request(path = '/api/test'): Request {
  return { method: 'GET', path } as Request;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('errorHandler', () => {
  it('returns 404 for an unknown route', () => {
    const res = response();
    notFoundHandler(request(), res);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({
      error: { message: 'Route not found: GET /api/test' },
    });
  });

  it('maps ZodError to 400 with validation details', () => {
    const res = response();
    errorHandler(new ZodError([]), request(), res, vi.fn() as NextFunction);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: { message: 'Validation failed', details: expect.any(Object) },
    });
  });

  it('maps AppError to its status code', () => {
    const res = response();
    errorHandler(new AppError('Forbidden', 403), request(), res, vi.fn() as NextFunction);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error: { message: 'Forbidden' } });
  });

  it('maps an unexpected Error to 500 and logs it', () => {
    const res = response();
    errorHandler(new Error('boom'), request('/api/boom'), res, vi.fn() as NextFunction);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: { message: 'boom' } });
    expect(logger.error).toHaveBeenCalledWith(
      'Unhandled error',
      expect.objectContaining({ message: 'boom', path: '/api/boom' }),
    );
  });

  it('maps a non-Error throw to 500', () => {
    const res = response();
    errorHandler('unexpected', request(), res, vi.fn() as NextFunction);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: { message: 'Unknown error' } });
  });

  it('maps exposed 4xx body-parser errors (e.g. 415 unsupported encoding) without logging 500 (F-09)', () => {
    const res = response();
    const parserErr = Object.assign(new Error('unsupported content encoding "br"'), {
      status: 415,
      statusCode: 415,
      type: 'encoding.unsupported',
      expose: true,
    });
    errorHandler(parserErr, request('/api/test'), res, vi.fn() as NextFunction);
    expect(res.status).toHaveBeenCalledWith(415);
    expect(res.json).toHaveBeenCalledWith({
      error: { message: 'unsupported content encoding "br"' },
    });
    expect(logger.error).not.toHaveBeenCalled();
  });
});
