import { Router } from 'express';
import {
  universalSearch,
  recordSearchInsight,
  getTrendingTags,
  getQuizzesByTag,
} from '../controllers/search.controller.js';
import { optionalAuth, protect } from '../middleware/auth.middleware.js';

const router = Router();

// Universal search endpoint
router.get('/universal', optionalAuth, universalSearch);
router.post('/insights', protect, recordSearchInsight);

// Trending hashtags endpoint
router.get('/trending-tags', optionalAuth, getTrendingTags);

// Specific hashtag feed endpoint
router.get('/tags/:tag', optionalAuth, getQuizzesByTag);

export default router;
