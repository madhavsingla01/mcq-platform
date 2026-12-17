type Visibility = 'public' | 'private' | 'unlisted';

export function buildMyQuizzesFilter(
  userId: unknown,
  includeDrafts: boolean,
  search: string,
  visibility?: Visibility
): Record<string, unknown> {
  const filter: Record<string, unknown> = includeDrafts
    ? { uploader: userId }
    : { uploader: userId, 'metadata.savedAsDraft': { $ne: true } };

  if (search) filter.$text = { $search: search };
  if (visibility) filter.visibility = visibility;
  return filter;
}

export function getMyQuizzesSort(sortBy: string): Record<string, 1 | -1> {
  switch (sortBy) {
    case 'updated':
      return { updatedAt: -1, _id: -1 };
    case 'oldest':
      return { createdAt: 1, _id: 1 };
    case 'title':
      return { title: 1, _id: 1 };
    case 'questions':
      return { questionCount: -1, createdAt: -1, _id: -1 };
    case 'attempts':
      return { totalAttempts: -1, createdAt: -1, _id: -1 };
    case 'newest':
    default:
      return { createdAt: -1, _id: -1 };
  }
}
