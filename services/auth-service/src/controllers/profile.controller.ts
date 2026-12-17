import mongoose from 'mongoose';
import type { Types } from 'mongoose';
import type { Request } from 'express';
import User from '../models/User.model.js';
import type { UserDocument, UserFields } from '../models/User.model.js';
import Quiz from '../models/Quiz.model.js';
import Follow from '../models/Follow.model.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { profileAccess, changeProfileFollow } from '../services/profile-social.service.js';
import { readSessionToken } from '../utils/sessionToken.js';

const USER_PUBLIC_SELECT = 'name username avatar banner bio quizCount followersCount followingCount activityCount isProfilePublic isPrivate createdAt socialLinks';
const RELATIONSHIP_USER_SELECT = 'name username avatar bio quizCount followersCount followingCount isPrivate isProfilePublic';
const AVAILABLE_ACCOUNT = { isActive: { $ne: false }, isDeleted: { $ne: true }, isSuspended: { $ne: true } };

type ProfileListUser = Pick<UserFields, 'name' | 'username' | 'avatar' | 'bio' | 'quizCount' |
  'followersCount' | 'followingCount'> & { _id: Types.ObjectId };
type RelationshipUser = ProfileListUser & Pick<UserFields, 'isPrivate' | 'isProfilePublic'>;
type BlockEdge = { blocker: Types.ObjectId; blocked: Types.ObjectId };

async function relationshipListUsers(users: RelationshipUser[], viewer?: Pick<UserDocument, '_id' | 'role'>) {
  const ids = users.map(user => user._id);
  const viewerId = viewer?._id;
  const following = new Set<string>();
  const blocked = new Set<string>();
  if (viewerId && ids.length) {
    const db = mongoose.connection.db;
    if (!db) throw new AppError('Relationship list unavailable', 503);
    const [followEdges, blockEdges] = await Promise.all([
      Follow.find({ follower: viewerId, following: { $in: ids } }).select('following').lean(),
      db.collection<BlockEdge>('blocks').find({ $or: [
        { blocker: viewerId, blocked: { $in: ids } }, { blocker: { $in: ids }, blocked: viewerId },
      ] }).project<BlockEdge>({ _id: 0, blocker: 1, blocked: 1 }).toArray(),
    ]);
    followEdges.forEach(edge => following.add(String(edge.following)));
    blockEdges.forEach(edge => blocked.add(String(viewerId.equals(edge.blocker) ? edge.blocked : edge.blocker)));
  }
  return users.filter(user => !blocked.has(String(user._id))).map(({ isPrivate, isProfilePublic, ...user }) => {
    const isFollowing = following.has(String(user._id));
    const showBio = (!isPrivate && isProfilePublic !== false) || viewerId?.equals(user._id) || isFollowing || viewer?.role === 'admin';
    return { ...user, bio: showBio ? user.bio : '', ...(viewerId ? { isFollowing } : {}) };
  });
}

function readPageNumber(value: unknown, fallback: number): number {
  return typeof value === 'string' ? Number.parseInt(value, 10) || fallback : fallback;
}

export const resolveUserByIdentifier = async (identifier: string | undefined, selectFields = USER_PUBLIC_SELECT) => {
  if (!identifier) return null;
  const clean = identifier.replace(/^@/, '').trim();
  const isId = mongoose.isValidObjectId(clean);
  const query = isId
    ? { $or: [{ _id: clean }, { username: clean.toLowerCase() }] }
    : { username: clean.toLowerCase() };
  return User.findOne({ ...query, ...AVAILABLE_ACCOUNT }).select(selectFields);
};

export const canViewPrivateDetails = async (
  targetUser: Pick<UserDocument, '_id' | 'isPrivate' | 'isProfilePublic'> | null,
  viewer: Pick<UserDocument, '_id'> | null | undefined,
  req?: Request,
) => {
  if (!targetUser) return false;
  const isPrivate = Boolean(targetUser.isPrivate || targetUser.isProfilePublic === false);
  if (!viewer) return !isPrivate;
  if (viewer._id.equals(targetUser._id)) return true;
  const access = await profileAccess(viewer._id.toHexString(), targetUser._id.toHexString(),
    req ? readSessionToken(req) : '', req?.get('x-request-id'));
  if (!access.canViewProfile || access.isBlocked || access.isBlockedBy) throw new AppError('This profile is unavailable', 403);
  return access.canViewDetails;
};

const publicQuizFilterFor = (userId: Types.ObjectId) => ({
    uploader: userId,
    isRestricted: { $ne: true },
    accessType: { $ne: 'invite_only' },
    $or: [{ visibility: 'public' }, { visibility: null, isPublic: true }],
    'metadata.savedAsDraft': { $ne: true },
    challengeStatus: { $nin: ['draft', 'publishing'] },
});

export const getProfile = catchAsync(async (req, res, next) => {
  const user = await resolveUserByIdentifier(
    req.params.username,
    'name username avatar banner bio socialLinks quizCount followersCount followingCount activityCount isProfilePublic isPrivate createdAt'
  );

  if (!user) {
    return next(new AppError('User not found', 404));
  }

  const isOwnProfile = req.user && String(req.user._id) === String(user._id);
  const isPrivate = Boolean(user.isPrivate || user.isProfilePublic === false);
  const access = req.user && !isOwnProfile
    ? await profileAccess(String(req.user._id), String(user._id), readSessionToken(req), req.get('x-request-id')) : null;
  if (access && !access.canViewProfile) throw new AppError('This profile is unavailable', 403);
  const canViewDetails = Boolean(isOwnProfile) || (access ? access.canViewDetails && !access.isBlocked : !isPrivate);
  const isFollowing = req.user && !access?.isBlocked
    ? Boolean(await Follow.exists({ follower: req.user._id, following: user._id }))
    : false;

  const quizCount = await Quiz.countDocuments({ ...publicQuizFilterFor(user._id), isChallenge: { $ne: true } });

  const profileData = {
    _id: user._id,
    name: user.name,
    username: user.username,
    avatar: user.avatar,
    banner: user.banner || '',
    bio: canViewDetails ? user.bio : '',
    socialLinks: canViewDetails ? user.socialLinks || [] : [],
    quizCount,
    quizzesCount: quizCount,
    followersCount: user.followersCount || 0,
    followingCount: user.followingCount || 0,
    activityCount: user.activityCount || 0,
    isFollowing,
    isBlocked: access?.isBlocked || false,
    isBlockedBy: access?.isBlockedBy || false,
    isOwnProfile,
    isPrivate,
    isProfilePublic: !isPrivate,
    createdAt: user.createdAt,
  };

  res.set('Cache-Control', 'private, no-store').json({
    success: true,
    data: { profile: profileData },
  });
});

export const getUserQuizzes = catchAsync(async (req, res, next) => {
  const user = await resolveUserByIdentifier(req.params.username, '_id isPrivate isProfilePublic');

  if (!user) {
    return next(new AppError('User not found', 404));
  }

  const canAccess = await canViewPrivateDetails(user, req.user, req);
  const privateView = req.query.visibility === 'private';
  if (privateView && !req.user?._id.equals(user._id)) {
    return next(new AppError('Private quizzes are only visible to their owner', 403));
  }
  const page = Math.max(1, readPageNumber(req.query.page, 1));
  const limit = Math.max(1, Math.min(100, readPageNumber(req.query.limit, 10)));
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

  const filter = privateView
    ? { uploader: user._id, isChallenge: { $ne: true }, isRestricted: { $ne: true },
        'metadata.savedAsDraft': { $ne: true }, $or: [{ visibility: 'private' }, { visibility: null, isPublic: { $ne: true } }] }
    : publicQuizFilterFor(user._id);

  const quizzes = await Quiz.find(filter)
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .populate<{ uploader: Pick<ProfileListUser, '_id' | 'name' | 'username' | 'avatar'> | null }>('uploader', 'name username avatar')
    .lean();

  const total = await Quiz.countDocuments(filter);
  const decoratedQuizzes = quizzes.map((q) => ({
    ...q,
    isLiked: false,
    isBookmarked: false,
  }));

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

export const followUser = catchAsync(async (req, res) => {
  res.set('Cache-Control', 'private, no-store').json(await changeProfileFollow(req.params.username ?? '', readSessionToken(req), 'POST', req.get('x-request-id')));
});

export const unfollowUser = catchAsync(async (req, res) => {
  res.set('Cache-Control', 'private, no-store').json(await changeProfileFollow(req.params.username ?? '', readSessionToken(req), 'DELETE', req.get('x-request-id')));
});

export const listFollowers = catchAsync(async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const user = await resolveUserByIdentifier(req.params.username);
  if (!user) {
    throw new AppError('User not found', 404);
  }

  const canAccess = await canViewPrivateDetails(user, req.user, req);
  const page = Math.max(readPageNumber(req.query.page, 1), 1);
  const limit = Math.min(Math.max(readPageNumber(req.query.limit, 20), 1), 60);
  const skip = (page - 1) * limit;

  if (!canAccess) {
    return res.json({
      success: true,
      data: {
        users: [],
        isPrivate: true,
        requiresFollow: true,
        pagination: { total: 0, page: 1, limit, pages: 0 },
      },
    });
  }

  const [edges, total] = await Promise.all([
    Follow.find({ following: user._id })
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate<{ follower: RelationshipUser | null }>({ path: 'follower', select: RELATIONSHIP_USER_SELECT, match: AVAILABLE_ACCOUNT })
      .lean(),
    Follow.countDocuments({ following: user._id }),
  ]);

  const decoratedUsers = await relationshipListUsers(edges.map(edge => edge.follower).filter(user => user != null), req.user);

  res.json({
    success: true,
    data: {
      users: decoratedUsers,
      pagination: {
        total,
        page,
        limit,
        pages: Math.ceil(total / limit),
      },
    },
  });
});

export const listFollowing = catchAsync(async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const user = await resolveUserByIdentifier(req.params.username);
  if (!user) {
    throw new AppError('User not found', 404);
  }

  const canAccess = await canViewPrivateDetails(user, req.user, req);
  const page = Math.max(readPageNumber(req.query.page, 1), 1);
  const limit = Math.min(Math.max(readPageNumber(req.query.limit, 20), 1), 60);
  const skip = (page - 1) * limit;

  if (!canAccess) {
    return res.json({
      success: true,
      data: {
        users: [],
        isPrivate: true,
        requiresFollow: true,
        pagination: { total: 0, page: 1, limit, pages: 0 },
      },
    });
  }

  const [edges, total] = await Promise.all([
    Follow.find({ follower: user._id })
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate<{ following: RelationshipUser | null }>({ path: 'following', select: RELATIONSHIP_USER_SELECT, match: AVAILABLE_ACCOUNT })
      .lean(),
    Follow.countDocuments({ follower: user._id }),
  ]);

  const decoratedUsers = await relationshipListUsers(edges.map(edge => edge.following).filter(user => user != null), req.user);

  res.json({
    success: true,
    data: {
      users: decoratedUsers,
      pagination: {
        total,
        page,
        limit,
        pages: Math.ceil(total / limit),
      },
    },
  });
});

export const getUserActivity = catchAsync(async (_req, res) => {
  res.json({
    success: true,
    data: {
      activities: [],
      total: 0,
      pagination: { total: 0, page: 1, limit: 10, pages: 0 },
    },
  });
});

