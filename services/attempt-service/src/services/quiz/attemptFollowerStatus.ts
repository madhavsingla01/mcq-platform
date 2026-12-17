import Follow from '../../models/Follow.model.js';

export async function attemptFollowerStatus(viewerId: string, creatorId: string) {
  if (!viewerId) return 'guest';
  if (!creatorId) return 'unknown';
  if (viewerId === creatorId) return 'creator';
  try {
    const relationship = await Follow.exists({ follower: viewerId, following: creatorId }).maxTimeMS(300);
    return relationship ? 'follower' : 'non-follower';
  } catch {
    return 'unknown';
  }
}
