import { AppError } from "../../middleware/error.middleware.js";
import type { Request } from 'express';
import { isRecord } from '../../utils/requestValues.js';

interface UploadAccess {
  userId?: unknown;
  guestSessionId?: unknown;
}

export const assertUploadAccess = (
  upload: UploadAccess, req: Pick<Request<Record<string, string>, unknown, unknown>, 'user' | 'get' | 'body' | 'query'>,
) => {
  if (upload.userId) {
    if (!req.user) throw new AppError("Authentication is required to access this upload", 401);
    if (String(upload.userId) !== String(req.user._id)) {
      throw new AppError("Not authorized to access this upload", 403);
    }
    return;
  }

  const bodySessionId = isRecord(req.body) ? req.body.sessionId : undefined;
  const sessionId = req.get("x-client-session-id") || req.get("x-quiz-session-id") || bodySessionId || req.query?.sessionId;
  if (!upload.guestSessionId || !sessionId || upload.guestSessionId !== sessionId) {
    throw new AppError("Not authorized to access this guest upload", 403);
  }
};
