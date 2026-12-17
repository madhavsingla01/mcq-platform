import type { ApplicationState, CountryPolicy, SellerField, SellerFields } from '@quizfocus/contracts/v1/seller.js';
import { AppError } from '../middleware/error.middleware.js';

const nextStates: Record<ApplicationState, readonly ApplicationState[]> = {
  DRAFT: ['SUBMITTED', 'WITHDRAWN'], SUBMITTED: ['UNDER_REVIEW', 'ACTION_REQUIRED', 'WITHDRAWN'],
  UNDER_REVIEW: ['ACTION_REQUIRED', 'APPROVED', 'REJECTED', 'WITHDRAWN'],
  ACTION_REQUIRED: ['DRAFT', 'SUBMITTED', 'WITHDRAWN'], APPROVED: [],
  REJECTED: ['DRAFT', 'UNDER_REVIEW'], WITHDRAWN: ['DRAFT'],
};
type Actor = { kind: 'applicant' | 'reviewer' | 'system'; userId: string };

export function assertApplicationTransition(current: ApplicationState, target: ApplicationState, ownerId: string, actor: Actor): void {
  if (!nextStates[current].includes(target)) throw new AppError('Application cannot move to this state', 409);
  if (actor.kind === 'applicant') {
    if (actor.userId !== ownerId || !['DRAFT', 'SUBMITTED', 'WITHDRAWN'].includes(target)) throw new AppError('Application action is not permitted', 403);
  } else if (actor.kind === 'reviewer') {
    if (actor.userId === ownerId || !['UNDER_REVIEW', 'ACTION_REQUIRED', 'APPROVED', 'REJECTED'].includes(target)) {
      throw new AppError('Seller applications require an independent reviewer', 403);
    }
  } else if (target !== 'ACTION_REQUIRED' || current !== 'SUBMITTED') {
    throw new AppError('Automated checks cannot approve sellers', 403);
  }
}

/** Evidence is loaded from authoritative services, never accepted from draft fields. */
export interface SubmissionEvidence {
  emailVerified: boolean;
  sessionRiskCleared: boolean;
  identityVerified: boolean;
  taxVerified: boolean;
  policyVersion: string;
  agreementVersion: string;
  agreementAccepted: boolean;
}
export function submissionRequirements(fields: SellerFields, policy: CountryPolicy | undefined,
  evidence: SubmissionEvidence, expected: { policyVersion: string; agreementVersion: string }) {
  const required: SellerField[] = ['sellerType', 'country', 'legalName', 'storeName', 'storeSlug', 'contactEmail'];
  if (fields.sellerType === 'BUSINESS') required.push('businessName');
  if (policy) required.push(...policy.requiredFields, ...(fields.sellerType === 'BUSINESS' ? policy.businessRequiredFields : []));
  const missingFields = [...new Set(required)].filter(field => !fields[field]);
  const blockers: string[] = [];
  if (!policy || policy.country !== fields.country || !fields.sellerType || !policy.sellerTypes.includes(fields.sellerType)) blockers.push('COUNTRY_OR_SELLER_TYPE_UNSUPPORTED');
  if (!evidence.emailVerified) blockers.push('EMAIL_VERIFICATION_REQUIRED');
  if (!evidence.sessionRiskCleared) blockers.push('AUTHENTICATION_REVIEW_REQUIRED');
  if (policy?.identityVerificationRequired && !evidence.identityVerified) blockers.push('IDENTITY_VERIFICATION_REQUIRED');
  if (policy?.taxVerificationRequired && !evidence.taxVerified) blockers.push('TAX_VERIFICATION_REQUIRED');
  if (evidence.policyVersion !== expected.policyVersion || evidence.agreementVersion !== expected.agreementVersion || !evidence.agreementAccepted) {
    blockers.push('CURRENT_AGREEMENT_REQUIRED');
  }
  return { missingFields, blockers, eligible: missingFields.length === 0 && blockers.length === 0 };
}
