import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { AppError } from '../middleware/error.middleware.js';

export interface MediaViewer {
  id?: string;
  role?: string;
  tokenVersion?: number;
  sessionId?: string | null;
}

export type AuthenticatedViewer = MediaViewer & { id: string };
export type UploadFile = Pick<Express.Multer.File, 'path' | 'originalname' | 'size'>;
export type MediaRequest = Request<ParamsDictionary, unknown, unknown>;
export type MediaHandler = RequestHandler<ParamsDictionary, unknown, unknown>;

declare module 'express-serve-static-core' {
  interface Request {
    user?: MediaViewer;
    mediaViewer?: MediaViewer;
    chatConversationId?: string;
  }
}

export function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function errorMessage(value: unknown) {
  return value instanceof Error ? value.message : typeof value === 'string' ? value : 'Unknown error';
}

export function requireViewer(viewer: MediaViewer | undefined): AuthenticatedViewer {
  if (!viewer?.id) throw new AppError('Sign in to upload or manage media', 401);
  return { ...viewer, id: viewer.id };
}

export function endpoint(fn: (req: MediaRequest, res: Response<unknown>, next: NextFunction) => Promise<unknown>): MediaHandler {
  return (req, res, next) => { fn(req, res, next).catch(next); };
}
