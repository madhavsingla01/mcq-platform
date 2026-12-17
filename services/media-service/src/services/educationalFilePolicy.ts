import path from 'node:path';
import { AppError } from '../middleware/error.middleware.js';
import { EducationalResourceFormats } from '@quizfocus/contracts/v1/media-source-release.js';

type EducationalKind = 'document' | 'spreadsheet' | 'mcq_bank';
export function educationalFileKind(filename: string, mimeType: string, assetType?: string | null): EducationalKind {
  const allowed = EducationalResourceFormats.find(format => format.extension === path.extname(filename).toLowerCase());
  if (!allowed || allowed.mimeType !== mimeType || (assetType && assetType !== allowed.kind))
    throw new AppError('File type and MIME type do not match a supported resource', 400);
  return allowed.kind;
}
