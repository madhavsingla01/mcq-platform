import { describe, it, expect, beforeEach } from '@jest/globals';
import {
  buildRevisionSnapshot,
  computeRevisionDigest,
  recordQuizRevision,
  listQuizRevisions,
  getQuizRevision,
  executeRevisionRestore,
} from '../dist/services/quiz/quizRevision.service.js';
import { DomainError } from '../dist/domain/errors/DomainError.js';

function createMemoryRevisionStore() {
  let seq = 1;
  const rows = [];

  return {
    rows,
    async findLatest(quizId, ownerId) {
      const matching = rows
        .filter((r) => r.quizId === quizId && r.ownerId === ownerId)
        .sort((a, b) => b.revision - a.revision);
      return matching[0] ? structuredClone(matching[0]) : null;
    },
    async listMetadata(quizId, ownerId, limit) {
      return rows
        .filter((r) => r.quizId === quizId && r.ownerId === ownerId)
        .sort((a, b) => b.revision - a.revision)
        .slice(0, limit)
        .map(({ snapshot: _snap, ...meta }) => structuredClone(meta));
    },
    async findById(quizId, revisionId, ownerId) {
      const hit = rows.find(
        (r) => r.quizId === quizId && r._id === revisionId && r.ownerId === ownerId
      );
      return hit ? structuredClone(hit) : null;
    },
    async create(input) {
      const rec = {
        _id: `rev_${seq++}`,
        ...structuredClone(input),
        createdAt: new Date(1700000000000 + seq * 1000).toISOString(),
      };
      rows.push(rec);
      return structuredClone(rec);
    },
    async pruneOld(quizId, ownerId, keepCount) {
      const owned = rows
        .filter((r) => r.quizId === quizId && r.ownerId === ownerId)
        .sort((a, b) => b.revision - a.revision);
      const dropIds = new Set(owned.slice(keepCount).map((r) => r._id));
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (dropIds.has(rows[i]._id)) {
          rows.splice(i, 1);
        }
      }
    },
  };
}

describe('Quiz Revision History Service', () => {
  let store;

  beforeEach(() => {
    store = createMemoryRevisionStore();
  });

  it('builds deterministic snapshots and deduplicates identical consecutive autosaves', async () => {
    const quiz = {
      _id: 'quiz_1',
      title: 'Distributed Consensus',
      category: 'Systems',
      difficulty: 'Hard',
      visibility: 'private',
      metadata: { savedAsDraft: true },
      settings: { timeLimit: 15, timerMode: 'strict', showExplanation: true },
    };
    const questions = [
      {
        questionNumber: 1,
        orderIndex: 0,
        questionText: 'What property does Raft guarantee on leader election?',
        questionType: 'multiple_choice',
        options: [
          { optionId: 'o1', label: 'A', text: 'Election Safety', isCorrect: true },
          { optionId: 'o2', label: 'B', text: 'Zero Latency', isCorrect: false },
        ],
        correctAnswer: 'A',
        marks: 2,
      },
    ];

    const first = await recordQuizRevision({
      quiz,
      questions,
      ownerId: 'user_1',
      source: 'autosave',
      store,
    });
    const duplicateAutosave = await recordQuizRevision({
      quiz,
      questions,
      ownerId: 'user_1',
      source: 'autosave',
      store,
    });

    expect(first.revision).toBe(1);
    expect(first.totalMarks).toBe(2);
    expect(first.summary).toContain('Autosaved draft');
    expect(duplicateAutosave._id).toBe(first._id);
    expect(store.rows).toHaveLength(1);
    expect(computeRevisionDigest(buildRevisionSnapshot(quiz, questions))).toBe(first.contentHash);
  });

  it('tracks incremental versions and enforces retention cap', async () => {
    const baseQuiz = { _id: 'quiz_cap', title: 'Cap Test', visibility: 'private' };

    for (let i = 1; i <= 5; i += 1) {
      await recordQuizRevision({
        quiz: { ...baseQuiz, title: `Cap Test v${i}` },
        questions: [{ questionText: `Question ${i}`, marks: 1 }],
        ownerId: 'owner_Cap',
        source: i === 5 ? 'publish' : 'manual_draft',
        maxRetained: 3,
        store,
      });
    }

    const list = await listQuizRevisions({ quizId: 'quiz_cap', ownerId: 'owner_Cap', store });
    expect(list).toHaveLength(3);
    expect(list.map((r) => r.revision)).toEqual([5, 4, 3]);
    expect(list[0].source).toBe('publish');

    const otherOwnerList = await listQuizRevisions({ quizId: 'quiz_cap', ownerId: 'stranger', store });
    expect(otherOwnerList).toEqual([]);
  });

  it('restores a previous revision cleanly and blocks restoration when attempts exist', async () => {
    const v1Quiz = { _id: 'quiz_restore', title: 'Initial Version', isChallenge: false };
    const v1 = await recordQuizRevision({
      quiz: v1Quiz,
      questions: [{ questionText: 'Q1', options: [{ label: 'A', text: 'Yes', isCorrect: true }], correctAnswer: 'A', marks: 3 }],
      ownerId: 'owner_r',
      source: 'manual_draft',
      store,
    });

    const v2 = await recordQuizRevision({
      quiz: { ...v1Quiz, title: 'Edited Version' },
      questions: [
        { questionText: 'Q1', marks: 3 },
        { questionText: 'Q2', marks: 2 },
      ],
      ownerId: 'owner_r',
      source: 'edit',
      store,
    });

    expect(v2.revision).toBe(2);
    const loadedV1 = await getQuizRevision({
      quizId: 'quiz_restore',
      revisionId: v1._id,
      ownerId: 'owner_r',
      store,
    });

    // Blocked when attempts > 0
    await expect(
      executeRevisionRestore({
        quiz: v1Quiz,
        revisionRecord: loadedV1,
        ownerId: 'owner_r',
        attemptCount: 2,
        applyRestore: async () => ({ quiz: v1Quiz, questions: [] }),
        store,
      })
    ).rejects.toThrow(DomainError);

    // Succeeds when attempts === 0 and creates revision 3 ('restore')
    let restoredTitle = '';
    const outcome = await executeRevisionRestore({
      quiz: v1Quiz,
      revisionRecord: loadedV1,
      ownerId: 'owner_r',
      attemptCount: 0,
      applyRestore: async (snapshot) => {
        restoredTitle = snapshot.title;
        return {
          quiz: { ...v1Quiz, title: snapshot.title },
          questions: snapshot.questions,
        };
      },
      store,
    });

    expect(restoredTitle).toBe('Initial Version');
    expect(outcome.restoredRevision.revision).toBe(3);
    expect(outcome.restoredRevision.source).toBe('restore');
    expect(outcome.restoredRevision.summary).toContain('Restored from v1');
  });
});
