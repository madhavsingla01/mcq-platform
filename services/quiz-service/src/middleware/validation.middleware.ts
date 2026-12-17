/**
 * Request validation middleware.
 * Lightweight schema-based validation for request bodies and params.
 */

import { AppError } from './error.middleware.js';
import type { RequestHandler } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { isRecord } from '../utils/requestValues.js';

type ValidationMiddleware = RequestHandler<ParamsDictionary, unknown, unknown>;
interface FieldRules {
  required?: boolean;
  type?: string;
  min?: number;
  max?: number;
  pattern?: RegExp;
  email?: boolean;
}

/**
 * Validate request body against a schema.
 * Schema format: { fieldName: { required: bool, type: string, min: number, max: number, pattern: RegExp } }
 * @param {Object} schema - Validation schema
 */
export const validateBody = (schema: Record<string, FieldRules>): ValidationMiddleware => {
  return (req, res, next) => {
    const errors: string[] = [];
    const body = isRecord(req.body) ? req.body : {};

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
      if (rules.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value))) {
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
export const validateObjectId = (paramName = 'id'): ValidationMiddleware => {
  return (req, res, next) => {
    const id = req.params[paramName];
    if (typeof id !== 'string' || !/^[0-9a-fA-F]{24}$/.test(id)) {
      return next(new AppError(`Invalid ${paramName}`, 400));
    }
    next();
  };
};

/**
 * Validate that a param is a valid MongoDB ObjectId OR a symbolic Quiz Code.
 * Accepts:
 * - 24-character hexadecimal ObjectId
 * - Symbolic Quiz Code: '!QZ-XXXXXX', 'QZ-XXXXXX', or '#QZ-XXXXXX'
 */
export const validateQuizIdentifier = (paramName = 'id'): ValidationMiddleware => {
  return (req, res, next) => {
    const val = req.params[paramName];
    if (!val) {
      return next(new AppError(`${paramName} is required`, 400));
    }
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(val);
    const isQuizCode = /^(!|#)?[a-zA-Z0-9_-]{3,30}$/.test(val);
    if (!isObjectId && !isQuizCode) {
      return next(new AppError(`Invalid ${paramName}`, 400));
    }
    next();
  };
};

export default { validateBody, validateObjectId, validateQuizIdentifier };
