import { DomainError } from '../errors/DomainError.js';

/** Shared by full question replacement and copy-on-use authoring. */
export function assertQuestionMutationAllowed(isChallenge: boolean, attemptCount: number, nextQuestionCount: number): void {
  if (attemptCount > 0) throw new DomainError('Questions cannot be replaced after attempts exist', 409);
  if (isChallenge && nextQuestionCount > 10) throw new DomainError('Challenges cannot have more than 10 questions', 409);
}
