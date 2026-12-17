import type { RequestHandler } from 'express';
import type { AuthenticatedUser } from '../../../domain/entities/authenticated-user.js';
import { AppError } from '../../../shared/errors/app-error.js';

export interface IntegrationFeatures {
  mcp: boolean;
  mcpOAuth: boolean;
  webhooks: boolean;
  imports: boolean;
  generation: boolean;
}

export const aiStatusController = (capabilities: IntegrationFeatures): RequestHandler<
  Record<string, string>, unknown, unknown, unknown, { user?: AuthenticatedUser }
> => (_req, res, next) => {
  const { user } = res.locals;
  if (!user) return next(new AppError('Authentication required', 401, 'UNAUTHENTICATED'));
  res.json({
    success: true,
    data: {
      enabled: capabilities.generation,
      connectors: capabilities.generation ? ['generation'] : [],
      message: capabilities.generation ? 'Quiz generation is configured' : 'AI connectors are not configured',
      capabilities,
      requestedBy: user.id,
    },
  });
};
