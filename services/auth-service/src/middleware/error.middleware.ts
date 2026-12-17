import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { isRecord } from '../utils/requestValues.js';

type ErrorDetail = string | { path: string; message: string };

/**
 * Custom application error class.
 */
export class AppError extends Error {
  readonly statusCode: number;
  readonly status: 'fail' | 'error';
  readonly isOperational = true;
  readonly errors: readonly ErrorDetail[] | null;

  constructor(message: string, statusCode: number, errors: readonly ErrorDetail[] | null = null) {
    super(message);
    this.statusCode = statusCode;
    this.status = `${statusCode}`.startsWith('4') ? 'fail' : 'error';
    this.errors = errors;

    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Wrap async route handlers to catch errors.
 */
type AsyncHandler = (req: Request<ParamsDictionary, unknown, unknown>, res: Response, next: NextFunction) => Promise<unknown>;

export const catchAsync = (fn: AsyncHandler): RequestHandler<ParamsDictionary, unknown, unknown> => {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
};

/**
 * 404 handler — catch unmatched routes.
 */
export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({
    success: false,
    message: 'Route not found',
    path: req.originalUrl,
    method: req.method
  });
};

/**
 * Global error handler middleware.
 */
function normalizeError(error: unknown): AppError | undefined {
  if (error instanceof AppError) return error;
  if (!isRecord(error)) return undefined;
  // Mongoose validation error
  if (error.name === 'ValidationError') {
    const errors = isRecord(error.errors) ? Object.values(error.errors).flatMap((detail) =>
      isRecord(detail) && typeof detail.message === 'string' ? [detail.message] : []
    ) : [];
    return new AppError('Validation failed', 400, errors);
  }

  // Mongoose duplicate key
  if (error.code === 11000) {
    const field = isRecord(error.keyValue) ? Object.keys(error.keyValue)[0] : undefined;
    return new AppError(field ? `Duplicate value for field: ${field}` : 'Duplicate value', 400);
  }

  // Mongoose cast error (invalid ID)
  if (error.name === 'CastError') {
    const path = typeof error.path === 'string' ? error.path : 'value';
    const value = error.value;
    const detail = typeof value === 'string' || typeof value === 'number' ? `: ${value}` : '';
    return new AppError(`Invalid ${path}${detail}`, 400);
  }

  // JWT errors
  if (error.name === 'JsonWebTokenError') {
    return new AppError('Invalid token', 401);
  }
  if (error.name === 'TokenExpiredError') {
    return new AppError('Token expired', 401);
  }

  // Multer file size error
  if (error.code === 'LIMIT_FILE_SIZE') {
    return new AppError('File too large', 413);
  }
  return undefined;
}

export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, _next) => {
  const normalized = normalizeError(error);
  const detail = isRecord(error) ? error : {};
  const statusCode = normalized?.statusCode ||
    (typeof detail.statusCode === 'number' && detail.statusCode ? detail.statusCode : 500);
  const isProduction = process.env.NODE_ENV === 'production';
  const isInternal500 = statusCode >= 500;
  if (isInternal500) {
    const requestId = req.get('x-request-id');
    console.error(JSON.stringify({
      category: 'auth-request-error',
      method: req.method,
      status: statusCode,
      ...(typeof detail.code === 'number' ? { code: detail.code } : {}),
      ...(/^[\w.-]{1,100}$/.test(requestId || '') ? { requestId } : {}),
    }));
  }

  const response = {
    success: false,
    message: isInternal500 && isProduction ? 'Internal server error' : normalized?.message ??
      (typeof detail.message === 'string' ? detail.message : 'Internal server error'),
    data: null,
    errors: (normalized ? normalized.errors : detail.errors) ||
      (process.env.NODE_ENV === 'development' ? [normalized?.stack ?? detail.stack] : []),
  };

  res.status(statusCode).json(response);
};

export default { AppError, catchAsync, notFoundHandler, errorHandler };
