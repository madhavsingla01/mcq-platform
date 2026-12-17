/**
 * File upload middleware using Multer.
 * Configures storage, file type validation, and size limits.
 */

import multer from 'multer';
import path from 'path';
import os from 'os';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { AppError } from './error.middleware.js';
import { generateNumericId } from '../utils/generateId.js';
import env from '../config/env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Allowed file types
const ALLOWED_TYPES = {
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-excel': 'xls',
  'text/csv': 'csv',
  'text/tab-separated-values': 'tsv',
  'text/tsv': 'tsv',
  'application/json': 'json',
  'text/plain': 'txt',
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/zip': 'zip',
  'application/x-zip-compressed': 'zip',
};

const ALLOWED_EXTENSIONS = ['.xlsx', '.xls', '.csv', '.tsv', '.json', '.txt', '.pdf', '.docx', '.zip', '.bundle'];

// Storage configuration
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadPath = path.join(os.tmpdir(), 'quizfocus-upload-quarantine', 'parser-service');
    if (!fs.existsSync(uploadPath)) {
      fs.mkdirSync(uploadPath, { recursive: true });
    }
    cb(null, uploadPath);
  },
  filename: (req, file, cb) => {
    const uniqueId = generateNumericId();
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${uniqueId}${ext}`);
  },
});

// File filter
const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  const mimeValid = ALLOWED_TYPES[file.mimetype];
  const extValid = ALLOWED_EXTENSIONS.includes(ext);

  if (mimeValid || extValid) {
    cb(null, true);
  } else {
    cb(new AppError(`File type not supported. Allowed: ${ALLOWED_EXTENSIONS.join(', ')}`, 400), false);
  }
};

// Image upload configuration
const imageStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadPath = path.join(__dirname, '..', 'uploads', 'covers');
    cb(null, uploadPath);
  },
  filename: (req, file, cb) => {
    const uniqueId = generateNumericId();
    const ext = path.extname(file.originalname).toLowerCase() || '.png';
    cb(null, `cover_${uniqueId}${ext}`);
  },
});

const ALLOWED_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg'];
const ALLOWED_IMAGE_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/svg+xml',
];

const imageFileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  const mimeValid = ALLOWED_IMAGE_MIMES.includes(file.mimetype);
  const extValid = ALLOWED_IMAGE_EXTENSIONS.includes(ext);

  if (mimeValid || extValid) {
    cb(null, true);
  } else {
    cb(new AppError(`Only images are allowed: ${ALLOWED_IMAGE_EXTENSIONS.join(', ')}`, 400), false);
  }
};

/**
 * Upload image middleware (up to 8MB)
 */
export const uploadImage = (fieldName = 'image') => {
  return (req, res, next) => {
    const maxSize = 8 * 1024 * 1024; // 8MB

    const upload = multer({
      storage: imageStorage,
      fileFilter: imageFileFilter,
      limits: { fileSize: maxSize },
    }).single(fieldName);

    upload(req, res, (err) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return next(new AppError('Image too large. Maximum size is 8MB', 413));
        }
        return next(new AppError(err.message, 400));
      }
      if (err) return next(err);
      next();
    });
  };
};

/**
 * Create upload middleware with dynamic size limit based on auth status.
 */
export const uploadFile = (fieldName = 'file') => {
  return (req, res, next) => {
    const maxSize = req.user ? env.MAX_FILE_SIZE_AUTH : env.MAX_FILE_SIZE_GUEST;

    const upload = multer({
      storage,
      fileFilter,
      limits: { fileSize: maxSize },
    }).single(fieldName);

    upload(req, res, (err) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          const maxMB = (maxSize / 1024 / 1024).toFixed(1);
          return next(new AppError(`File too large. Maximum size: ${maxMB}MB`, 413));
        }
        return next(new AppError(err.message, 400));
      }
      if (err) return next(err);
      if (!req.file) return next(new AppError('No file uploaded', 400));
      next();
    });
  };
};

export const persistValidatedUpload = async (req, res, next) => {
  if (!req.file) return next(new AppError('No validated file to store', 400));

  const destination = path.join(__dirname, '..', 'uploads', 'temp');
  const filePath = path.join(destination, path.basename(req.file.filename));
  const stagingPath = path.join(destination, `.${path.basename(req.file.filename)}.tmp`);

  try {
    await fs.promises.mkdir(destination, { recursive: true });
    await fs.promises.copyFile(req.file.path, stagingPath);
    await fs.promises.rename(stagingPath, filePath);
    await fs.promises.unlink(req.file.path);
    req.file.destination = destination;
    req.file.path = filePath;
    next();
  } catch (error) {
    const cleanupErrors = [];
    for (const candidate of [req.file.path, stagingPath, filePath]) {
      try {
        await fs.promises.unlink(candidate);
      } catch (cleanupError) {
        if (cleanupError.code !== 'ENOENT') cleanupErrors.push(cleanupError.message);
      }
    }
    if (cleanupErrors.length) {
      return next(new AppError('Could not store validated upload or clean temporary files', 500, [
        { code: 'UPLOAD_STORAGE_FAILURE', detail: { error: error.message, cleanupErrors } },
      ]));
    }
    next(error);
  }
};

export default { uploadFile, uploadImage };
