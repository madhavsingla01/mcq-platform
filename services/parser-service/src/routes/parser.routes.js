import { Router } from 'express';
import { parseFile, applyMapping, getPreview, searchImportedRows } from '../controllers/parser.controller.js';
import { createParseJob } from '../controllers/job.controller.js';
import { createSpreadsheetView } from '../controllers/spreadsheet.controller.js';
import {
  listTemplates,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  downloadSampleFormat,
  inspectUploadWithOptions,
  createImportJob,
  listImportJobs,
  getImportJob,
  getImportRows,
  updateImportRow,
  bulkUpdateImportRows,
  cancelImportJob,
  retryImportJob,
  deleteImportJob,
  downloadErrorReportCsv,
  commitImportJob,
} from '../controllers/importWorkspace.controller.js';
import { optionalAuth, protect } from '../middleware/auth.middleware.js';
import { validateObjectId } from '../middleware/validation.middleware.js';

const router = Router();

// Inter-service async parsing jobs (Media Service -> Parser Service)
router.post('/jobs', createParseJob);
router.post('/jobs/spreadsheet-view', createSpreadsheetView);
router.post('/api/v1/parser/jobs', createParseJob);

// Safe Preview retrieval endpoint
// Asset previews are served only through published marketplace listings or the owner.

// Sample template downloads
router.get('/samples/:format', downloadSampleFormat);

// Reusable Mapping Template CRUD
router.get('/templates', protect, listTemplates);
router.post('/templates', protect, createTemplate);
router.patch('/templates/:templateId', protect, validateObjectId('templateId'), updateTemplate);
router.delete('/templates/:templateId', protect, validateObjectId('templateId'), deleteTemplate);

// Universal File Import Workspace (staged async jobs, row review, error CSV, idempotent commit)
router.post('/imports/inspect/:uploadId', validateObjectId('uploadId'), optionalAuth, inspectUploadWithOptions);
router.post('/imports/jobs', optionalAuth, createImportJob);
router.get('/imports/jobs', optionalAuth, listImportJobs);
router.get('/imports/jobs/:jobId', validateObjectId('jobId'), optionalAuth, getImportJob);
router.delete('/imports/jobs/:jobId', validateObjectId('jobId'), optionalAuth, deleteImportJob);
router.get('/imports/jobs/:jobId/rows', validateObjectId('jobId'), optionalAuth, getImportRows);
router.post('/imports/jobs/:jobId/rows/bulk', validateObjectId('jobId'), optionalAuth, bulkUpdateImportRows);
router.patch('/imports/jobs/:jobId/rows/:rowId', validateObjectId('jobId'), validateObjectId('rowId'), optionalAuth, updateImportRow);
router.post('/imports/jobs/:jobId/cancel', validateObjectId('jobId'), optionalAuth, cancelImportJob);
router.post('/imports/jobs/:jobId/retry', validateObjectId('jobId'), optionalAuth, retryImportJob);
router.get('/imports/jobs/:jobId/errors.csv', validateObjectId('jobId'), optionalAuth, downloadErrorReportCsv);
router.post('/imports/jobs/:jobId/commit', validateObjectId('jobId'), optionalAuth, commitImportJob);

// Legacy upload parsing endpoints
router.post('/parse/:uploadId', validateObjectId('uploadId'), optionalAuth, parseFile);
router.post('/map/:uploadId', validateObjectId('uploadId'), optionalAuth, applyMapping);
router.get('/preview/:uploadId', validateObjectId('uploadId'), optionalAuth, getPreview);
router.get('/preview/:uploadId/search', validateObjectId('uploadId'), optionalAuth, searchImportedRows);

export default router;
