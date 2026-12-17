import mongoose from 'mongoose';
import User from '../models/User.model.js';
import Quiz from '../models/Quiz.model.js';
import Follow from '../models/Follow.model.js';
import Block from '../models/Block.model.js';
import Attempt from '../models/Attempt.model.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { decorateQuizzesForViewer, publicQuizFilter } from '../services/social/activity.service.js';
import { canViewPrivateDetails, resolveUserByIdentifier } from './social.controller.js';

const publicQuizFilterFor = (userId, viewerId = null) => {
  const isOwner = viewerId && String(viewerId) === String(userId);
  if (isOwner) {
    return { uploader: userId };
  }
  return {
    uploader: userId,
    ...publicQuizFilter,
  };
};

export const getProfile = catchAsync(async (req, res, next) => {
  const user = await resolveUserByIdentifier(
    req.params.username,
    'name username avatar banner bio socialLinks quizCount followersCount followingCount activityCount isProfilePublic isPrivate preferences createdAt'
  );

  if (!user) {
    return next(new AppError('User not found', 404));
  }

  // Check reciprocal block status
  let isBlocked = false;
  let isBlockedBy = false;
  if (req.user) {
    const [viewerBlockedTarget, targetBlockedViewer] = await Promise.all([
      Block.exists({ blocker: req.user._id, blocked: user._id }),
      Block.exists({ blocker: user._id, blocked: req.user._id }),
    ]);
    isBlocked = Boolean(viewerBlockedTarget);
    isBlockedBy = Boolean(targetBlockedViewer);
  }

  if (isBlockedBy) {
    return res.status(403).json({
      success: false,
      message: 'This profile is unavailable',
      data: { isUnavailable: true, isBlockedBy: true },
    });
  }

  const isOwnProfile = req.user && String(req.user._id) === String(user._id);
  const canViewDetails = !isBlocked && (await canViewPrivateDetails(user, req.user));
  const isFollowing = req.user && !isBlocked
    ? Boolean(await Follow.exists({ follower: req.user._id, following: user._id }))
    : false;
  const isPrivate = Boolean(user.isPrivate || user.isProfilePublic === false);

  // Authoritative user statistics across quizzes, challenges, and engagement
  const [
    quizCount,
    challengesHostedCount,
    challengesParticipatedCount,
    engagementStats,
  ] = await Promise.all([
    Quiz.countDocuments(publicQuizFilterFor(user._id, req.user?._id)),
    Quiz.countDocuments({ uploader: user._id, isChallenge: true, ...publicQuizFilter }),
    Attempt.countDocuments({ $or: [{ userId: user._id }, { user: user._id }], isChallenge: true, isPractice: false, status: 'completed' }),
    Quiz.aggregate([
      { $match: { uploader: user._id, ...publicQuizFilter } },
      { $group: { _id: null, totalLikes: { $sum: '$likeCount' }, totalAttempts: { $sum: '$totalAttempts' } } },
    ]),
  ]);

  const totalLikes = engagementStats[0]?.totalLikes || 0;
  const totalAttempts = engagementStats[0]?.totalAttempts || 0;

  const profileData = {
    _id: user._id,
    name: user.name,
    username: user.username,
    avatar: user.avatar,
    banner: user.banner || '',
    bio: canViewDetails ? user.bio : '',
    socialLinks: canViewDetails ? (user.socialLinks || []) : [],
    quizCount,
    quizzesCount: quizCount,
    challengesHostedCount,
    challengesParticipatedCount,
    totalLikesReceived: totalLikes,
    totalAttemptsReceived: totalAttempts,
    followersCount: user.followersCount || 0,
    followingCount: user.followingCount || 0,
    activityCount: user.activityCount || 0,
    isFollowing,
    isBlocked,
    isBlockedBy,
    isOwnProfile,
    isPrivate,
    isProfilePublic: !isPrivate,
    showRankOnProfile: user.preferences?.showRankOnProfile !== false,
    preferences: isOwnProfile ? user.preferences : { showRankOnProfile: user.preferences?.showRankOnProfile !== false },
    createdAt: user.createdAt,
    stats: {
      quizzesCount: quizCount,
      challengesHostedCount,
      challengesParticipatedCount,
      totalLikes,
      totalAttempts,
      followersCount: user.followersCount || 0,
      followingCount: user.followingCount || 0,
    },
  };

  res.json({
    success: true,
    data: { profile: profileData },
  });
});

export const getUserQuizzes = catchAsync(async (req, res, next) => {
  const user = await resolveUserByIdentifier(req.params.username, '_id isPrivate isProfilePublic');

  if (!user) {
    return next(new AppError('User not found', 404));
  }

  const canAccess = await canViewPrivateDetails(user, req.user);
  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 10;
  const skip = (page - 1) * limit;

  if (!canAccess) {
    return res.json({
      success: true,
      data: {
        quizzes: [],
        total: 0,
        page,
        limit,
        totalPages: 0,
        isPrivate: true,
        requiresFollow: true,
        pagination: {
          total: 0,
          page,
          limit,
          pages: 0,
        },
      },
    });
  }

  const filter = { ...publicQuizFilterFor(user._id, req.user?._id) };
  if (req.query.type === 'challenge' || req.query.isChallenge === 'true') {
    filter.isChallenge = true;
  } else if (req.query.type === 'quiz') {
    filter.isChallenge = { $ne: true };
  }

  const quizzes = await Quiz.find(filter)
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .populate('uploader', 'name username avatar')
    .lean();

  const total = await Quiz.countDocuments(filter);
  const decoratedQuizzes = await decorateQuizzesForViewer(quizzes, req.user?._id);

  res.json({
    success: true,
    data: {
      quizzes: decoratedQuizzes,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      pagination: {
        total,
        page,
        limit,
        pages: Math.ceil(total / limit),
      },
    },
  });
});
