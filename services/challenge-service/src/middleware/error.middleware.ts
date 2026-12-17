import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { isRecord } from '../utils/requestValues.js';

export class AppError extends Error {
  readonly status: 'fail' | 'error';
  readonly isOperational = true;

  constructor(message: string, readonly statusCode: number) {
    super(message);
    this.status = String(statusCode).startsWith('4') ? 'fail' : 'error';
    Error.captureStackTrace(this, this.constructor);
  }
}

type ChallengeRequest = Request<ParamsDictionary, unknown, unknown>;
type AsyncHandler = (req: ChallengeRequest, res: Response<unknown>, next: NextFunction) => Promise<unknown>;

export const catchAsync = (fn: AsyncHandler): RequestHandler<ParamsDictionary, unknown, unknown> =>
  (req, res, next) => { fn(req, res, next).catch(next); };

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError(`Challenge route not found: ${req.method} ${req.originalUrl}`, 404));
};

function mongoError(error: Record<string, unknown>): { message: string; statusCode: number } | undefined {
  if (error.name === 'ValidationError') {
    const details = isRecord(error.errors) ? Object.values(error.errors).flatMap(item =>
      isRecord(item) && typeof item.message === 'string' ? [item.message] : []
    ) : [];
    return { statusCode: 400, message: details.join('; ') || 'Invalid challenge data.' };
  }
  if (error.name === 'CastError') return { statusCode: 400, message: 'Invalid identifier or value.' };
  if (error.code === 11000) return { statusCode: 409, message: 'A record with the same unique value already exists.' };
  return undefined;
}

export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  const raw = isRecord(error) ? error : {};
  const detail = mongoError(raw) ?? raw;
  const statusCode = typeof detail.statusCode === 'number' && Number.isInteger(detail.statusCode) &&
    detail.statusCode >= 400 && detail.statusCode <= 599 ? detail.statusCode : 500;
  const development = process.env.NODE_ENV === 'development';
  if (development) console.error('[Challenge Service Error]:', error);

  res.status(statusCode).json({
    success: false,
    status: typeof raw.status === 'string' ? raw.status : 'error',
    message: (statusCode < 500 || development) && typeof detail.message === 'string' && detail.message
      ? detail.message : 'Internal Server Error',
    ...(development && { stack: raw.stack }),
  });
};
