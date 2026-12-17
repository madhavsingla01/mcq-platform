import { createHash } from 'node:crypto';
import QuizRevision, {
  type IRevisionOptionSnapshot,
  type IRevisionQuestionSnapshot,
  type IRevisionQuizSnapshot,
  type IRevisionSectionSnapshot,
  type IRevisionSettingsSnapshot,
  type RevisionSource,
} from '../../models/QuizRevision.model.js';
export type {
  IRevisionOptionSnapshot,
  IRevisionQuestionSnapshot,
  IRevisionQuizSnapshot,
  IRevisionSectionSnapshot,
  IRevisionSettingsSnapshot,
  RevisionSource,
};
import { DomainError } from '../../domain/errors/DomainError.js';
import { assertQuestionMutationAllowed } from '../../domain/services/QuestionMutationPolicy.js';

export interface RevisionMetadataRecord {
  _id: string;
  quizId: string;
  ownerId: string;
  revision: number;
  source: RevisionSource;
  summary: string;
  contentHash: string;
  questionCount: number;
  totalMarks: number;
  createdAt: string;
}

export interface RevisionFullRecord extends RevisionMetadataRecord {
  snapshot: IRevisionQuizSnapshot;
}

export interface CreateRevisionRecordInput {
  quizId: string;
  ownerId: string;
  revision: number;
  source: RevisionSource;
  summary: string;
  contentHash: string;
  questionCount: number;
  totalMarks: number;
  snapshot: IRevisionQuizSnapshot;
}

export interface QuizRevisionStore {
  findLatest(quizId: string, ownerId: string): Promise<RevisionFullRecord | null>;
  listMetadata(quizId: string, ownerId: string, limit: number): Promise<RevisionMetadataRecord[]>;
  findById(quizId: string, revisionId: string, ownerId: string): Promise<RevisionFullRecord | null>;
  create(input: CreateRevisionRecordInput): Promise<RevisionFullRecord>;
  pruneOld(quizId: string, ownerId: string, keepCount: number): Promise<void>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const toPlainObject = (value: unknown): Record<string, unknown> => {
  if (!isRecord(value)) return {};
  const maybeToObject = value['toObject'];
  if (typeof maybeToObject === 'function') {
    const result: unknown = maybeToObject.call(value);
    if (isRecord(result)) return result;
  }
  return value;
};

const toStringValue = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

const toNumberValue = (value: unknown, fallback = 0): number => {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num : fallback;
};

const toBooleanValue = (value: unknown, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback;

const toStringId = (value: unknown): string => {
  if (typeof value === 'string') return value;
  if (isRecord(value)) {
    if (typeof value['_id'] === 'string') return value['_id'];
    if (typeof value['toHexString'] === 'function') {
      const hex: unknown = value['toHexString'].call(value);
      if (typeof hex === 'string') return hex;
    }
    if (typeof value['toString'] === 'function') {
      const str: unknown = value['toString'].call(value);
      if (typeof str === 'string' && str !== '[object Object]') return str;
    }
  }
  if (value !== null && value !== undefined && typeof value !== 'object') {
    return String(value);
  }
  if (typeof value === 'object' && value !== null && typeof value.toString === 'function') {
    const str = value.toString();
    return str === '[object Object]' ? '' : str;
  }
  return '';
};

const normalizeMediaArray = (value: unknown): Record<string, unknown>[] => {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map((entry) => ({ ...entry }));
};

const normalizeOptions = (value: unknown): IRevisionOptionSnapshot[] => {
  if (!Array.isArray(value)) return [];
  const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  return value.filter(isRecord).map((opt, index) => {
    const fallbackLabel = letters[index] ?? String(index + 1);
    return {
      optionId: toStringValue(opt['optionId'], `opt_${index + 1}`),
      label: toStringValue(opt['label'], fallbackLabel),
      text: toStringValue(opt['text'], ''),
      isCorrect: toBooleanValue(opt['isCorrect'], false),
      accessibilityMedia: normalizeMediaArray(opt['accessibilityMedia']),
    };
  });
};

const normalizeSettings = (quizPlain: Record<string, unknown>): IRevisionSettingsSnapshot => {
  const rawSettings = toPlainObject(quizPlain['settings']);
  const rawMode = toStringValue(rawSettings['timerMode'], 'none');
  const timerMode: 'none' | 'soft' | 'strict' =
    rawMode === 'soft' || rawMode === 'strict' ? rawMode : 'none';
  return {
    timeLimit: Math.max(0, toNumberValue(rawSettings['timeLimit'], 0)),
    timerMode,
    instantFeedback: toBooleanValue(rawSettings['instantFeedback'], false),
    shuffleQuestions: toBooleanValue(rawSettings['shuffleQuestions'], false),
    shuffleOptions: toBooleanValue(rawSettings['shuffleOptions'], false),
    showExplanation: toBooleanValue(rawSettings['showExplanation'], true),
    allowReview: toBooleanValue(rawSettings['allowReview'], true),
  };
};

export const buildRevisionSnapshot = (
  quizInput: unknown,
  questionsInput: unknown[]
): IRevisionQuizSnapshot => {
  const quiz = toPlainObject(quizInput);
  const metadata = toPlainObject(quiz['metadata']);
  const rawDeadline = quiz['deadlineAt'];
  let deadlineIso: string | null = null;
  if (rawDeadline instanceof Date && !Number.isNaN(rawDeadline.getTime())) {
    deadlineIso = rawDeadline.toISOString();
  } else if (typeof rawDeadline === 'string' && rawDeadline.trim().length > 0) {
    const parsed = new Date(rawDeadline);
    if (!Number.isNaN(parsed.getTime())) {
      deadlineIso = parsed.toISOString();
    }
  }

  const rawTags = quiz['tags'];
  const tags = Array.isArray(rawTags)
    ? rawTags.map((tag) => (typeof tag === 'string' ? tag.trim() : '')).filter(Boolean).slice(0, 20)
    : [];

  const rawSections = quiz['sections'];
  const sections: IRevisionSectionSnapshot[] = Array.isArray(rawSections)
    ? rawSections
        .filter(isRecord)
        .map((sec, sIdx) => ({
          id: toStringValue(sec['id'], `sec_${sIdx + 1}`),
          title: toStringValue(sec['title'], `Section ${sIdx + 1}`).trim() || `Section ${sIdx + 1}`,
          description: toStringValue(sec['description'], ''),
          orderIndex: toNumberValue(sec['orderIndex'], sIdx),
        }))
        .slice(0, 50)
    : [];

  const questions: IRevisionQuestionSnapshot[] = questionsInput.map((rawQ, idx) => {
    const q = toPlainObject(rawQ);
    const sourceBankIdRaw = q['sourceBankQuestionId'];
    const sourceBankQuestionId = sourceBankIdRaw ? toStringId(sourceBankIdRaw) || null : null;
    const rawOrder = toNumberValue(q['orderIndex'], idx);
    const rawNum = toNumberValue(q['questionNumber'], idx + 1);
    const marks = Math.max(1, toNumberValue(q['marks'], 1));
    const negativeMarks = Math.max(0, toNumberValue(q['negativeMarks'], 0));
    const rawCorrectAnswer = q['correctAnswer'];
    let correctAnswer: unknown = null;
    if (Array.isArray(rawCorrectAnswer)) {
      correctAnswer = rawCorrectAnswer.map((item) => String(item));
    } else if (
      typeof rawCorrectAnswer === 'string' ||
      typeof rawCorrectAnswer === 'number' ||
      typeof rawCorrectAnswer === 'boolean'
    ) {
      correctAnswer = rawCorrectAnswer;
    }
    const qTagsRaw = q['tags'];
    const qTags = Array.isArray(qTagsRaw)
      ? qTagsRaw.map((t) => (typeof t === 'string' ? t.trim() : '')).filter(Boolean).slice(0, 15)
      : [];
    const rawSectionId = q['sectionId'];
    const sectionId = typeof rawSectionId === 'string' && rawSectionId.trim() ? rawSectionId.trim() : null;

    return {
      questionNumber: rawNum,
      orderIndex: rawOrder,
      questionText: toStringValue(q['questionText'], toStringValue(q['question'], '')),
      questionType: toStringValue(q['questionType'], toStringValue(q['type'], 'multiple_choice')),
      options: normalizeOptions(q['options']),
      correctAnswer,
      explanation: toStringValue(q['explanation'], ''),
      explanationMedia: normalizeMediaArray(q['explanationMedia']),
      marks,
      negativeMarks,
      difficulty: toStringValue(q['difficulty'], 'Medium'),
      category: toStringValue(q['category'], ''),
      sectionId,
      tags: qTags,
      accessibilityMedia: normalizeMediaArray(q['accessibilityMedia']),
      sourceBankQuestionId,
    };
  });

  return {
    title: toStringValue(quiz['title'], 'Untitled Quiz'),
    description: toStringValue(quiz['description'], ''),
    category: toStringValue(quiz['category'], 'General'),
    difficulty: toStringValue(quiz['difficulty'], 'Medium'),
    visibility: toStringValue(quiz['visibility'], 'private'),
    thumbnail: toStringValue(quiz['thumbnail'], ''),
    tags,
    sections,
    savedAsDraft: toBooleanValue(metadata['savedAsDraft'], false),
    isChallenge: toBooleanValue(quiz['isChallenge'], false),
    durationMinutes: Math.max(0, toNumberValue(quiz['durationMinutes'], 0)),
    deadlineAt: deadlineIso,
    accessType: toStringValue(quiz['accessType'], 'public'),
    settings: normalizeSettings(quiz),
    questions,
  };
};

export const computeSnapshotTotalMarks = (snapshot: IRevisionQuizSnapshot): number =>
  snapshot.questions.reduce((acc, q) => acc + Math.max(1, q.marks || 1), 0);

export const computeRevisionDigest = (snapshot: IRevisionQuizSnapshot): string =>
  createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');

export const summarizeRevision = (
  source: RevisionSource,
  prevSnapshot: IRevisionQuizSnapshot | null,
  nextSnapshot: IRevisionQuizSnapshot,
  restoredFromRevision?: number
): string => {
  const qCount = nextSnapshot.questions.length;
  const marks = computeSnapshotTotalMarks(nextSnapshot);
  const delta = prevSnapshot ? qCount - prevSnapshot.questions.length : 0;
  const deltaLabel = delta > 0 ? ` (+${delta})` : delta < 0 ? ` (${delta})` : '';
  const suffix = `${qCount} question${qCount === 1 ? '' : 's'}${deltaLabel} · ${marks} pts`;

  if (source === 'restore') {
    return restoredFromRevision
      ? `Restored from v${restoredFromRevision} (${suffix})`
      : `Restored revision (${suffix})`;
  }
  if (source === 'publish') {
    return `Published ${nextSnapshot.isChallenge ? 'challenge' : 'quiz'} (${suffix})`;
  }
  if (source === 'autosave') {
    return `Autosaved draft (${suffix})`;
  }
  if (source === 'manual_draft') {
    return `Saved draft (${suffix})`;
  }
  return `Updated ${nextSnapshot.isChallenge ? 'challenge' : 'quiz'} (${suffix})`;
};

const toMetadataRecord = (doc: unknown): RevisionMetadataRecord | null => {
  const plain = toPlainObject(doc);
  const id = toStringId(plain['_id']);
  const quizId = toStringId(plain['quizId']);
  const ownerId = toStringId(plain['ownerId']);
  if (!id || !quizId || !ownerId) return null;

  const rawSource = toStringValue(plain['source'], 'edit');
  const source: RevisionSource =
    rawSource === 'autosave' ||
    rawSource === 'manual_draft' ||
    rawSource === 'publish' ||
    rawSource === 'restore'
      ? rawSource
      : 'edit';

  const rawCreated = plain['createdAt'];
  const createdAt =
    rawCreated instanceof Date
      ? rawCreated.toISOString()
      : toStringValue(rawCreated, new Date().toISOString());

  return {
    _id: id,
    quizId,
    ownerId,
    revision: Math.max(1, toNumberValue(plain['revision'], 1)),
    source,
    summary: toStringValue(plain['summary'], ''),
    contentHash: toStringValue(plain['contentHash'], ''),
    questionCount: Math.max(0, toNumberValue(plain['questionCount'], 0)),
    totalMarks: Math.max(0, toNumberValue(plain['totalMarks'], 0)),
    createdAt,
  };
};

const toFullRecord = (doc: unknown): RevisionFullRecord | null => {
  const meta = toMetadataRecord(doc);
  if (!meta) return null;
  const plain = toPlainObject(doc);
  const rawSnapshot = toPlainObject(plain['snapshot']);
  const rawQuestions = Array.isArray(rawSnapshot['questions']) ? rawSnapshot['questions'] : [];
  const snapshot = buildRevisionSnapshot(rawSnapshot, rawQuestions);
  return {
    ...meta,
    snapshot,
  };
};

export const createMongooseQuizRevisionStore = (): QuizRevisionStore => ({
  async findLatest(quizId, ownerId) {
    const doc = await QuizRevision.findOne({ quizId, ownerId })
      .sort({ revision: -1 })
      .lean();
    return doc ? toFullRecord(doc) : null;
  },

  async listMetadata(quizId, ownerId, limit) {
    const docs = await QuizRevision.find({ quizId, ownerId })
      .select('_id quizId ownerId revision source summary contentHash questionCount totalMarks createdAt')
      .sort({ revision: -1 })
      .limit(limit)
      .lean();
    return docs.map(toMetadataRecord).filter((item): item is RevisionMetadataRecord => item !== null);
  },

  async findById(quizId, revisionId, ownerId) {
    const doc = await QuizRevision.findOne({ _id: revisionId, quizId, ownerId }).lean();
    return doc ? toFullRecord(doc) : null;
  },

  async create(input) {
    const created = await QuizRevision.create(input);
    const full = toFullRecord(created);
    if (!full) {
      throw new Error('Failed to normalize created QuizRevision record');
    }
    return full;
  },

  async pruneOld(quizId, ownerId, keepCount) {
    const keepDocs = await QuizRevision.find({ quizId, ownerId })
      .select('_id')
      .sort({ revision: -1 })
      .skip(keepCount)
      .lean();
    if (keepDocs.length === 0) return;
    const staleIds = keepDocs
      .map((item) => toStringId(toPlainObject(item)['_id']))
      .filter(Boolean);
    if (staleIds.length > 0) {
      await QuizRevision.deleteMany({ _id: { $in: staleIds }, quizId, ownerId });
    }
  },
});

const defaultStore = createMongooseQuizRevisionStore();

export interface RecordQuizRevisionInput {
  quiz: unknown;
  questions: unknown[];
  ownerId: string;
  source: RevisionSource;
  summary?: string;
  maxRetained?: number;
  restoredFromRevision?: number;
  store?: QuizRevisionStore;
}

export const recordQuizRevision = async ({
  quiz,
  questions,
  ownerId,
  source,
  summary,
  maxRetained = 30,
  restoredFromRevision,
  store = defaultStore,
}: RecordQuizRevisionInput): Promise<RevisionFullRecord | null> => {
  const quizPlain = toPlainObject(quiz);
  const quizId = toStringId(quizPlain['_id']);
  if (!quizId || !ownerId) return null;

  const snapshot = buildRevisionSnapshot(quizPlain, questions);
  const contentHash = computeRevisionDigest(snapshot);
  const latest = await store.findLatest(quizId, ownerId);

  if (source === 'autosave' && latest && latest.contentHash === contentHash) {
    return latest;
  }

  const nextRevision = (latest?.revision ?? 0) + 1;
  const totalMarks = computeSnapshotTotalMarks(snapshot);
  const resolvedSummary =
    summary && summary.trim().length > 0
      ? summary.trim().slice(0, 240)
      : summarizeRevision(source, latest?.snapshot ?? null, snapshot, restoredFromRevision);

  const created = await store.create({
    quizId,
    ownerId,
    revision: nextRevision,
    source,
    summary: resolvedSummary,
    contentHash,
    questionCount: snapshot.questions.length,
    totalMarks,
    snapshot,
  });

  if (maxRetained > 0) {
    await store.pruneOld(quizId, ownerId, maxRetained);
  }

  return created;
};

export const listQuizRevisions = async ({
  quizId,
  ownerId,
  limit = 25,
  store = defaultStore,
}: {
  quizId: string;
  ownerId: string;
  limit?: number;
  store?: QuizRevisionStore;
}): Promise<RevisionMetadataRecord[]> => {
  const clampedLimit = Math.min(Math.max(limit, 1), 50);
  return store.listMetadata(quizId, ownerId, clampedLimit);
};

export const getQuizRevision = async ({
  quizId,
  revisionId,
  ownerId,
  store = defaultStore,
}: {
  quizId: string;
  revisionId: string;
  ownerId: string;
  store?: QuizRevisionStore;
}): Promise<RevisionFullRecord | null> => {
  return store.findById(quizId, revisionId, ownerId);
};

export interface RestoreRevisionInput {
  quiz: unknown;
  revisionRecord: RevisionFullRecord;
  ownerId: string;
  attemptCount: number;
  applyRestore: (snapshot: IRevisionQuizSnapshot) => Promise<{
    quiz: unknown;
    questions: unknown[];
  }>;
  store?: QuizRevisionStore;
}

export const executeRevisionRestore = async ({
  quiz,
  revisionRecord,
  ownerId,
  attemptCount,
  applyRestore,
  store = defaultStore,
}: RestoreRevisionInput): Promise<{
  quiz: unknown;
  questions: unknown[];
  restoredRevision: RevisionFullRecord | null;
}> => {
  const quizPlain = toPlainObject(quiz);
  const isChallenge = toBooleanValue(quizPlain['isChallenge'], false);
  const snapshot = revisionRecord.snapshot;

  try {
    assertQuestionMutationAllowed(isChallenge, attemptCount, snapshot.questions.length);
  } catch (err) {
    if (err instanceof DomainError) {
      throw err;
    }
    throw new DomainError('Cannot restore revision once attempts exist on this quiz.', 409);
  }

  if (isChallenge && attemptCount > 0) {
    throw new DomainError('Challenges cannot be restored after participants have joined.', 409);
  }

  const applied = await applyRestore(snapshot);
  const restoredRevision = await recordQuizRevision({
    quiz: applied.quiz,
    questions: applied.questions,
    ownerId,
    source: 'restore',
    restoredFromRevision: revisionRecord.revision,
    store,
  });

  return {
    quiz: applied.quiz,
    questions: applied.questions,
    restoredRevision,
  };
};
