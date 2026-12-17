import { Router } from 'express';
import {
  blockUser,
  followUser,
  getChallengesOverview,
  getExplore,
  getFeed,
  getNotifications,
  getProfile,
  getProfileAccess,
  getUnreadNotificationCount,
  getUserActivity,
  getUserQuizzes,
  listBlockedUsers,
  listFollowers,
  listFollowing,
  markAllNotificationsRead,
  markNotificationRead,
  submitSocialReport,
  unblockUser,
  unfollowUser,
} from '../controllers/feedProfile.controller.js';
import { optionalAuth, protect } from '../../../../packages/social-core/src/middleware/auth.middleware.js';
import { validateObjectId } from '../../../../packages/social-core/src/middleware/validation.middleware.js';

const router = Router();

router.get('/challenges-overview', optionalAuth, getChallengesOverview);
router.get('/feed', optionalAuth, getFeed);
router.get('/explore', optionalAuth, getExplore);

router.get('/profile/:username', optionalAuth, getProfile);
router.get('/users/:username/access', protect, getProfileAccess);
router.get('/users/:username/quizzes', optionalAuth, getUserQuizzes);
router.get('/users/:username/activity', optionalAuth, getUserActivity);
router.get('/users/:username/followers', optionalAuth, listFollowers);
router.get('/users/:username/following', optionalAuth, listFollowing);
router.post('/users/:username/follow', protect, followUser);
router.delete('/users/:username/follow', protect, unfollowUser);
router.post('/users/:username/block', protect, blockUser);
router.delete('/users/:username/block', protect, unblockUser);
router.get('/blocks', protect, listBlockedUsers);
router.post('/reports', protect, submitSocialReport);

router.get('/notifications', protect, getNotifications);
router.get('/notifications/unread-count', protect, getUnreadNotificationCount);
router.patch('/notifications/read-all', protect, markAllNotificationsRead);
router.patch('/notifications/:id/read', validateObjectId('id'), protect, markNotificationRead);

export default router;
