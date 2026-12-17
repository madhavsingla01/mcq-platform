import { describe, it, expect } from '@jest/globals';
import {
  buildMyQuizzesFilter,
  getMyQuizzesSort,
} from '../src/domain/services/MyQuizzesQuery.js';

describe('My Quizzes query', () => {
  it('always scopes owner results and excludes drafts unless requested', () => {
    expect(buildMyQuizzesFilter('owner-1', false, '')).toEqual({
      uploader: 'owner-1',
      'metadata.savedAsDraft': { $ne: true },
    });
    expect(buildMyQuizzesFilter('owner-1', true, '')).toEqual({ uploader: 'owner-1' });
  });

  it('combines indexed search and visibility with the owner filter', () => {
    expect(buildMyQuizzesFilter('owner-1', false, 'algebra', 'unlisted')).toEqual({
      uploader: 'owner-1',
      'metadata.savedAsDraft': { $ne: true },
      $text: { $search: 'algebra' },
      visibility: 'unlisted',
    });
  });

  it('maps supported sort keys and safely defaults unknown keys', () => {
    expect(getMyQuizzesSort('title')).toEqual({ title: 1, _id: 1 });
    expect(getMyQuizzesSort('attempts')).toEqual({ totalAttempts: -1, createdAt: -1, _id: -1 });
    expect(getMyQuizzesSort('unexpected')).toEqual({ createdAt: -1, _id: -1 });
  });
});
