/**
 * Upload controller — handles file uploads.
 */

import path from 'path';
import fs from 'fs/promises';
import Upload from '../models/Upload.model.js';
import { catchAsync, AppError } from '../middleware/error.middleware.js';
import { logger } from '../utils/logger.js';
import { calculateFileHash, findDuplicateQuiz } from '../services/upload/fileHash.service.js';
import { assertUploadAccess } from '../utils/authorizeUpload.js';
import ImportJob from '../models/ImportJob.model.js';
import ImportRow from '../models/ImportRow.model.js';

/**
 * POST /api/upload
 */
export const uploadFile = catchAsync(async (req, res) => {
  const file = req.file;
  const ext = path.extname(file.originalname).toLowerCase().replace('.', '');
  const fileHash = await calculateFileHash(file.path);

  const duplicateQuiz = await findDuplicateQuiz({
    fileHash,
    uploaderId: req.user?._id || null,
  });

  const upload = await Upload.create({
    userId: req.user?._id || null,
    guestSessionId: req.user
      ? null
      : req.headers['x-client-session-id'] || req.headers['x-quiz-session-id'] || null,
    fileName: file.filename,
    originalName: file.originalname,
    fileType: ext,
    mimeType: req.detectedMimeType || 'application/octet-stream',
    fileSize: file.size,
    originalFileSize: file.size,
    filePath: file.path,
    fileHash,
    purpose: 'quiz-dataset',
    sanitizationStatus: req.sanitizationStatus || 'validated',
    status: 'uploaded',
    errorLog: req.securityWarning ? [req.securityWarning] : [],
  });

  logger.info(`File uploaded: ${file.originalname} (${(file.size / 1024).toFixed(1)}KB) [hash: ${fileHash.slice(0, 8)}...] → ${upload._id}`);

  res.status(201).json({
    success: true,
    message: 'File uploaded successfully',
    data: {
      upload: {
        id: upload._id,
        originalName: upload.originalName,
        fileType: upload.fileType,
        fileSize: upload.fileSize,
        fileHash: upload.fileHash,
        status: upload.status,
        securityWarning: req.securityWarning || null,
      },
      duplicateQuiz: duplicateQuiz
        ? {
            id: duplicateQuiz._id,
            title: duplicateQuiz.title,
            questionCount: duplicateQuiz.questionCount,
            createdAt: duplicateQuiz.createdAt,
          }
        : null,
    },
  });
});

/**
 * GET /api/upload/:id/duplicate
 */
export const checkUploadDuplicate = catchAsync(async (req, res, next) => {
  const upload = await Upload.findById(req.params.id);
  if (!upload) {
    return next(new AppError('Upload not found', 404));
  }

  assertUploadAccess(upload, req);

  const fileHash = upload.fileHash || (await calculateFileHash(upload.filePath));
  if (!upload.fileHash) {
    upload.fileHash = fileHash;
    await upload.save();
  }

  const duplicateQuiz = await findDuplicateQuiz({
    fileHash,
    uploaderId: req.user?._id || upload.userId || null,
  });

  res.json({
    success: true,
    data: {
      isDuplicate: Boolean(duplicateQuiz),
      fileHash,
      duplicateQuiz: duplicateQuiz
        ? {
            id: duplicateQuiz._id,
            title: duplicateQuiz.title,
            questionCount: duplicateQuiz.questionCount,
            createdAt: duplicateQuiz.createdAt,
          }
        : null,
    },
  });
});

/**
 * GET /api/upload/:id
 */
export const getUpload = catchAsync(async (req, res, next) => {
  const upload = await Upload.findById(req.params.id);

  if (!upload) {
    return next(new AppError('Upload not found', 404));
  }

  assertUploadAccess(upload, req);

  const safeUpload = upload.toObject();
  delete safeUpload.filePath;

  res.json({
    success: true,
    data: { upload: safeUpload },
  });
});

/**
 * DELETE /api/upload/:id
 */
export const deleteUpload = catchAsync(async (req, res, next) => {
  const upload = await Upload.findById(req.params.id);

  if (!upload) {
    return next(new AppError('Upload not found', 404));
  }

  assertUploadAccess(upload, req);

  await Promise.all([
    ImportRow.deleteMany({ uploadId: upload._id }),
    ImportJob.deleteMany({ uploadId: upload._id }),
    Upload.findByIdAndDelete(req.params.id),
    fs.rm(upload.filePath, { force: true }),
  ]);

  res.json({
    success: true,
    message: 'Upload deleted',
  });
});

/**
 * GET /api/upload/my
 */
export const getMyUploads = catchAsync(async (req, res) => {
  if (!req.user) {
    return res.json({ success: true, data: { uploads: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } } });
  }

  const filter = { userId: req.user._id };
  if (req.query.status && req.query.status !== 'all') {
    filter.status = String(req.query.status);
  }
  if (req.query.fileType && req.query.fileType !== 'all') {
    filter.fileType = String(req.query.fileType).toLowerCase();
  }
  if (req.query.search && String(req.query.search).trim()) {
    const safeTerm = String(req.query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.originalName = { $regex: safeTerm, $options: 'i' };
  }

  const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(String(req.query.limit || '20'), 10) || 20));
  const skip = (page - 1) * limit;

  const [uploads, total] = await Promise.all([
    Upload.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .select('-parsedData -filePath'),
    Upload.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: {
      uploads,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    },
  });
});

export default { uploadFile, checkUploadDuplicate, getUpload, deleteUpload, getMyUploads };
