/**
 * Request validation middleware.
 * Lightweight schema-based validation for request bodies and params.
 */

import type { RequestHandler } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { AppError } from './error.middleware.js';
import { isRecord } from '../utils/requestValues.js';

interface FieldRules {
  required?: boolean;
  type?: 'string' | 'number' | 'boolean' | 'object';
  min?: number;
  max?: number;
  pattern?: RegExp;
  email?: boolean;
}

/**
 * Validate request body against a schema.
 * Schema format: { fieldName: { required: bool, type: string, min: number, max: number, pattern: RegExp } }
 */
export const validateBody = (schema: Readonly<Record<string, FieldRules>>): RequestHandler<ParamsDictionary, unknown, unknown> => {
  return (req, _res, next) => {
    const errors: string[] = [];
    const body = req.body ?? {};
    if (!isRecord(body)) return next(new AppError('Request body must be a JSON object', 400));
    req.body = body;

    for (const [field, rules] of Object.entries(schema)) {
      const value = body[field];

      // Required check
      if (rules.required && (value === undefined || value === null || value === '')) {
        errors.push(`${field} is required`);
        continue;
      }

      if (value === undefined || value === null || value === '') continue;

      // Type check
      if (rules.type && typeof value !== rules.type) {
        errors.push(`${field} must be of type ${rules.type}`);
        continue;
      }

      // String validations
      if (typeof value === 'string') {
        if (rules.min && value.length < rules.min) {
          errors.push(`${field} must be at least ${rules.min} characters`);
        }
        if (rules.max && value.length > rules.max) {
          errors.push(`${field} must be at most ${rules.max} characters`);
        }
        if (rules.pattern && !rules.pattern.test(value)) {
          errors.push(`${field} format is invalid`);
        }
      }

      // Email validation
      if (rules.email && (typeof value !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))) {
        errors.push(`${field} must be a valid email address`);
      }
    }

    if (errors.length > 0) {
      return next(new AppError('Validation failed', 400, errors));
    }

    next();
  };
};

/**
 * Validate that a param is a valid MongoDB ObjectId.
 */
export const validateObjectId = (paramName = 'id'): RequestHandler => {
  return (req, _res, next) => {
    const id = req.params[paramName];
    if (!id || !/^[0-9a-fA-F]{24}$/.test(id)) {
      return next(new AppError(`Invalid ${paramName}`, 400));
    }
    next();
  };
};

export default { validateBody, validateObjectId };
