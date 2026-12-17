import mongoose from 'mongoose';
import type { BankQuestionFields } from '@quizfocus/contracts/v1/question-bank.js';
import QuestionBank from '../models/QuestionBank.model.js';
import { computeQuestionFingerprint, computeLegacyQuestionFingerprint } from '../utils/questionFingerprint.js';
import { AppError } from '../middleware/error.middleware.js';

export async function findEquivalentBankQuestion(input: BankQuestionFields, userId: mongoose.Types.ObjectId, excludeId?: string) {
  const fingerprint = computeQuestionFingerprint(input);
  const candidates = QuestionBank.find({ userId,
    ...(excludeId ? { _id: { $ne: new mongoose.Types.ObjectId(excludeId) } } : {}),
    fingerprint: { $in: [fingerprint, computeLegacyQuestionFingerprint(input)] } }).cursor();
  try {
    for await (const candidate of candidates) {
      if (computeQuestionFingerprint(candidate) === fingerprint) return candidate;
    }
  } finally { await candidates.close(); }
  return null;
}

/** Preserve historical fingerprints and forced copies while enforcing normal concurrent create requests. */
export async function storeBankQuestion(input: BankQuestionFields, userId: mongoose.Types.ObjectId, {
  force = false, sourceQuizId = null,
}: { force?: boolean; sourceQuizId?: mongoose.Types.ObjectId | null } = {}) {
  const fields = { ...input, options: input.options.map((option, index) => ({ ...option,
    label: option.label || String.fromCharCode(65 + index), optionId: option.optionId || new mongoose.Types.ObjectId().toHexString() })) };
  const fingerprint = computeQuestionFingerprint(fields);
  await QuestionBank.init();
  if (!force) {
    const item = await findEquivalentBankQuestion(fields, userId);
    if (item) return { item, isDuplicate: true };
  }
  try {
    const item = await QuestionBank.create({ ...fields, userId, fingerprint, version: 1, sourceQuizId,
      ...(force ? {} : { deduplicated: true }) });
    return { item, isDuplicate: false };
  } catch (error: unknown) {
    if (!force && typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      const item = await QuestionBank.findOne({ userId, fingerprint, deduplicated: true });
      if (item) return { item, isDuplicate: true };
      throw new AppError('Question changed while creating. Retry the request.', 409);
    }
    throw error;
  }
}
