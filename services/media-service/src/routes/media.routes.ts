import { Router } from 'express';
import { removeResourceFromLibrary, restoreResourceToLibrary } from '../controllers/resourceLibrary.controller.js';
import { deleteMyMedia, getAsset, getMyMedia, uploadImage, validateUrl, validateProfileImageReference } from '../controllers/media.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { limitAssetAccess } from '../middleware/assetAccessLimit.middleware.js';
import { createResourceRelease, getResourceRelease, getResourceCapture, getResourcePreservationBudget } from '../controllers/resourceRelease.controller.js';
import { receiveImage, verifyImageSignature } from '../middleware/upload.middleware.js';
import { requireMediaAuthor, requireMediaReferenceAuthor } from '../services/clipAccess.service.js';
import { getChatAttachmentStatus, prepareChatUpload, streamChatAttachment, uploadChatAttachment } from '../controllers/chatAttachment.controller.js';
import { clipCapabilities, receiveClip, uploadClip, importClipImage, getClip, retryClip, deleteClip, validateClipReferences, requestClipAccess, streamClip } from '../controllers/clip.controller.js';
import {
  initiateAsset,
  receiveEducationalUpload,
  uploadAsset,
  getAssetStatus,
  getAssetAccess,
  getAssetSpreadsheet,
  streamAssetContent,
  retryAsset,
  listEducationalAssets,
} from '../controllers/educationalAsset.controller.js';

const router = Router();
router.post('/chat/:conversationId/attachments', requireMediaAuthor, prepareChatUpload, uploadChatAttachment);
router.get('/chat/:conversationId/attachments/:assetId', requireMediaAuthor, getChatAttachmentStatus);
router.get('/chat/:conversationId/messages/:messageId/attachments/:assetId', requireMediaAuthor, streamChatAttachment);
router.get('/clip-capabilities', clipCapabilities);
router.post('/clips', requireMediaAuthor, receiveClip, uploadClip);
router.post('/clips/image-url', requireMediaAuthor, importClipImage);
router.post('/clips/validate-references', requireMediaReferenceAuthor, validateClipReferences);
router.post('/clips/access', requestClipAccess);
router.get('/clips/:id/content', streamClip);
router.get('/clips/:id', requireMediaAuthor, getClip);
router.post('/clips/:id/retry', requireMediaAuthor, retryClip);
router.delete('/clips/:id', requireMediaAuthor, deleteClip);

router.post('/images', requireAuth, receiveImage, verifyImageSignature, uploadImage);
router.post('/profile-images/validate-reference', requireAuth, validateProfileImageReference);
router.post('/validate-url', requireAuth, validateUrl);
router.get('/assets', requireAuth, getMyMedia);

// Educational Resource Asset Routes (Milestone 1)
router.post('/assets/initiate', requireAuth, initiateAsset);
router.get('/educational-assets', requireAuth, listEducationalAssets);
router.delete('/educational-assets/:id/library-entry', requireAuth, removeResourceFromLibrary);
router.post('/educational-assets/:id/library-entry/restore', requireAuth, restoreResourceToLibrary);
router.post('/assets/:id/source-releases', requireAuth, createResourceRelease);
router.get('/assets/:id/source-releases/:releaseId', requireAuth, getResourceRelease);
router.get('/resource-release-captures/:captureId', requireAuth, getResourceCapture);
router.get('/resource-release-storage', requireAuth, getResourcePreservationBudget);
router.post('/assets/:id/upload', requireAuth, receiveEducationalUpload, uploadAsset);
router.get('/assets/:id/status', requireAuth, getAssetStatus);
router.post('/assets/:id/retry', requireAuth, retryAsset);
router.get('/assets/:id/access', requireAuth, limitAssetAccess, getAssetAccess);
router.get('/assets/:id/spreadsheet', requireAuth, limitAssetAccess, getAssetSpreadsheet);
router.get('/assets/:id/content', requireAuth, limitAssetAccess, streamAssetContent);

router.delete('/assets/:id', requireAuth, deleteMyMedia);
router.get('/assets/:id/:variant?', getAsset);

export default router;
